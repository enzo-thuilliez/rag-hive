# Architecture

## Components

```text
frontend (Vite dev server :5173)          backend (uvicorn :8000)
┌──────────────────────────────┐          ┌───────────────────────────────────────┐
│ pages: Grid, Live map,       │          │ api/ (router, prefix /api)            │
│        Results, Review       │  /api/*  │   health.py                           │
│ api/client.ts                │ ───────► │   runs.py ── events/source.py         │
│ api/events.ts, api/graph.ts  │          │    │         (RunEventSource)         │
└──────────────────────────────┘  (proxy) │    └── agents/graph.py                │
                                          │ agents/ (LangGraph workflow)          │
                                          │   uses llm/ parsers/ chunkers/        │
                                          │        embedders/ retrievers/         │
                                          │        corpus/ evaluation/            │
                                          └───────────────────────────────────────┘
```

Every backend route, the OpenAPI docs included, lives under `/api`; every other path belongs to
the frontend ([ADR-004](../DECISIONS.md#adr-004-every-backend-route-lives-under-api)). In dev,
Vite proxies `/api` to the backend, so the browser stays same-origin. In production the same
split lets one origin serve both. Ports and hosts come from the root `.env`.

## Module map

Interfaces are frozen
([ADR-006](../DECISIONS.md#adr-006-interfaces-are-frozen-early-changing-one-takes-a-new-adr)).

| Module (`backend/src/rag_hive/`) | Role | State |
| --- | --- | --- |
| `config.py` | `Settings`: every tunable value, from env / `.env` | real |
| `core/wire.py`, `core/data.py` | `WireModel` (camelCase, frontend) and `DataModel` (snake_case, files and agent state) | real |
| `core/models.py` | `ParsedDocument`, `Chunk`, `ScoredChunk`: data between pipeline stages | real |
| `core/component.py`, `core/registry.py` | `Component` base and name → class `Registry` | real |
| `parsers/`, `chunkers/`, `retrievers/` | async ABC + registry each; every other module is a component and registers itself | real, one module per component |
| `retrievers/colpali.py` | searches page images, on `page` chunks only (ADR-012); needs the `embeddings` extra | real |
| `rerankers/` | `Reranker` ABC + registry (ADR-012); `cross_encoder.py`, needs the `embeddings` extra. Only runs when a config asks for it | real |
| `embedders/` | `Embedder` ABC + registry; `sentence_transformer.py`, BGE-M3 by default, needs the `embeddings` extra | real |
| `llm/` | `LLMProvider` ABC, `llm_registry`, `create_llm`; `ollama.py` is the only provider | real |
| `agents/profiler.py` | document profile: measured layout, language from the LLM | real |
| `agents/planner.py` | grid of components chosen by the LLM among those that can run here | real |
| `agents/qa_generator.py` | golden set, or questions from the LLM with checked passages | real |
| `agents/worker.py` | one pipeline run end to end with `PipelineRunner` | real |
| `agents/judge.py` | scores from `evaluation/`, no LLM | real |
| `agents/reporter.py` | ranking and ties from the scores, summary from the LLM | real |
| `agents/state.py` | `WorkflowState`, the LangGraph state | real |
| `agents/graph.py` | topology table, `build_workflow` (`StateGraph`), `build_run_graph` (dashboard) | real |
| `agents/topology.py` | `RunGraph` wire types | real |
| `events/` | `AgentEvent` schema, SSE framing, `RunEventBus` (live runs, in memory) | real |
| `agents/context.py` | `AgentContext` (LLM and event publisher), `AgentEmitter` | real |
| `corpus/models.py` | `CorpusEntry`, `CorpusManifest`, `DocumentProperties` | real |
| `corpus/manifest.py`, `corpus/download.py`, `corpus/derive.py`, `corpus/__main__.py` | manifest loading, checksum-verified download, image-only derived files, `make corpus` | real |
| `evaluation/golden.py` | `GoldenQuestion`, `ExpectedPassage` (validated), golden set loading | real |
| `benchmark/overall.py` | one ranking over several documents, each with the same weight | real |
| `benchmark/available.py` | which registered components can run here, and what the others need | real |
| `benchmark/parse_cache.py` | parsed documents kept in `data/parsed/`, shared by runs and benchmarks | real |
| `benchmark/planner_gap.py` | the Planner's grid against every grid of the same shape, `make planner-gap` | real |
| `benchmark/` | config grid, `PipelineRunner`, grid scoring, ranked report, `make bench` | real |
| `evaluation/decisions.py` | a person's decisions on draft questions, stored as the file each one is in | real |
| `evaluation/scoring.py` | scores of what a pipeline retrieved, share of passages a parser kept | real |
| `evaluation/ranking.py` | metrics by name, ties by paired bootstrap | real |
| `evaluation/span_matching.py` | which retrieved chunks cover which expected passages | real |
| `evaluation/overlap.py` | words that golden questions share with their passages, `make overlap` | real |
| `evaluation/metrics/retrieval.py` | recall at a token budget, recall@k, hit rate@k, MRR, nDCG@k, `RetrievalScores` | real |
| `evaluation/metrics/parsing.py` | normalized edit distance, TEDS | real |
| `runs/` | documents a run can use, uploads, `RunManager` (background runs), `RunStore` (every run saved on disk, ADR-013) | real |
| `api/` | the `/api` router | real |
| `schema.py` | `make schema`: wire schema to the frontend, data schemas to `docs/schemas/` | real |

### Workflow data flow

```text
WorkflowState(run_id, document_id, pdf_path, pages, ks, token_budgets, golden_set)
  → profiler      reads ProfilerInput      writes profile: DocumentProfile
  → planner       reads PlannerInput       writes plan: Plan (PipelineConfig list)
  → qa_generator  reads QAGeneratorInput   writes question_set: QuestionSet (GoldenQuestion list)
  → worker × N    gets WorkerInput (Send)  appends worker_outputs: WorkerOutput
  → judge         reads JudgeInput         writes scores: Scores (RetrievalScores per config)
  → reporter      reads ReporterInput      writes report: Report
```

Each node receives only its input model (LangGraph `input_schema`) and returns only the keys it
writes, so agent modules never import `WorkflowState`.

### Evaluation without chunk labels

Golden sets are committed as `data/golden/<document_id>.yaml`, one list of questions per document
(text spans only, never the PDF). They store expected passages as verbatim text with a page, not
chunk ids.
`span_matching.match_spans` decides which retrieved chunks cover which passages, and the
retrieval metrics work on that coverage, so every chunker is scored against the same labels.

Configs are ranked on recall at a token budget: at a fixed k, larger chunks simply retrieve more
text. Scores are kept per question, so the Reporter can say which configs the question set cannot
tell apart ([ADR-009](../DECISIONS.md#adr-009-pipeline-interfaces-that-components-and-scoring-can-be-built-on)).

### Embeddings

Retrievers never embed. The Worker embeds chunks and queries, and passes the vectors to any
retriever that sets `uses_embeddings`. A BM25 pipeline therefore has no embedder.

### Data schemas

`make schema` writes `docs/schemas/corpus-entry.schema.json`, `corpus-manifest.schema.json`,
`golden-question.schema.json` and `golden-set.schema.json` from the Pydantic models, for editors
and other tools that validate the corpus manifest and golden sets. A test fails if they are stale.

### Corpus

`data/corpus/manifest.yaml` (committed) pins each PDF by SHA-256; the PDFs live in
`data/corpus/raw/<id>.pdf` (gitignored, never committed). `make corpus` handles each entry:

| Entry | File present, checksum matches | File present, wrong checksum | File missing |
| --- | --- | --- | --- |
| `auto` | kept | downloaded again | downloaded, kept only if the checksum matches |
| `manual`, pinned | kept | error | instructions printed, error |
| `manual`, `sha256: ""` | error, prints the file's checksum to pin | same | instructions printed, error |

`derived` entries come after their sources. `make corpus` renders the source's selected pages
(`page_range`) into an image-only PDF in `data/corpus/derived/<id>.pdf` (gitignored), with
pypdfium2 for rendering and Pillow for writing. A derived file has no pinned checksum, since its
bytes depend on the rasterizer's version. Instead it records its source checksum, pages and dpi
in its PDF `Keywords`, and it is generated again whenever that record no longer matches the
manifest. It fails if its source is missing or does not match its pin.

It exits 1 if any entry is not ready. Downloads go to a temporary file first, so a failed or
mismatched download never leaves a file under the final name. CI validates the manifest
against `CorpusManifest` (`tests/test_corpus_manifest.py`) and never downloads.

## Endpoints

| Method | Path | Returns |
| --- | --- | --- |
| GET | `/api/health` | `HealthResponse` (`status`, `version`) |
| GET | `/api/components` | Registered components, and why some can't run here |
| GET | `/api/documents` | Corpus documents and uploads, and whether each PDF is present |
| POST | `/api/documents?name=` | Stores the PDF sent as the body, returns its `documentId` |
| GET | `/api/reviews` | Documents that have draft or reviewed questions, with how many are decided |
| GET | `/api/reviews/{document_id}` | Every question of a document with its decision |
| GET | `/api/reviews/{document_id}/questions/{question_id}/check` | Where the passages are on their page, and what makes them hard to score |
| PUT | `/api/reviews/{document_id}/questions/{question_id}` | Saves a question as edited, as undecided, accepted or rejected |
| POST | `/api/runs` | Starts the workflow on a corpus document or an upload, returns its `runId`. Can name the components to compare. Refused while `MAX_RUNNING_RUNS` runs are going on |
| GET | `/api/runs` | Every run with its document, start time and status, latest first |
| POST | `/api/runs/{run_id}/cancel` | Stops a run that is going on |
| GET | `/api/runs/{run_id}/results?metric=&questionType=` | The finished run's ranking on a metric, with one score per question |
| GET | `/api/runs/{run_id}/questions/{question_id}` | A question's passages, located on their page, and what each pipeline retrieved |
| GET | `/api/documents/{document_id}/pages/{number}` | A page as a PNG, 2 pixels per PDF point |
| GET | `/api/runs/{run_id}/events` | SSE stream of `AgentEvent` ([AGENTS.md](../AGENTS.md#sse-transport)) |
| GET | `/api/runs/{run_id}/graph` | `RunGraph` (static topology for now) |
| GET | `/api/docs`, `/api/openapi.json` | Swagger UI and the OpenAPI schema |

## Event stream

The endpoint reads from a `RunEventSource` (a FastAPI dependency): `RunEventBus`, the in-memory
bus agents publish to. It numbers events per run, replays those after a given `seq`, and ends the
stream once the run is closed. An unknown run returns 404. Events are lost when the backend stops.
See
[ADR-002](../DECISIONS.md#adr-002-sse-with-seq-ids-for-the-event-stream).

## Pipeline components

`parsers`, `chunkers`, `embedders`, `retrievers` and `rerankers` each expose an async ABC and a registry
([ADR-003](../DECISIONS.md#adr-003-async-component-interfaces-behind-name-registries)). Data
flows PDF → `ParsedDocument` (elements with page, type, bbox) → `Chunk`s (with provenance) →
vectors → `ScoredChunk`s.

## Wire types

Backend `WireModel`s serialize to camelCase JSON. `make schema` exports their JSON Schema to
`frontend/src/api/schema.json`; tests on both sides keep the TS mirror honest
([ADR-001](../DECISIONS.md#adr-001-backend-pydantic-models-own-the-wire-format)).
