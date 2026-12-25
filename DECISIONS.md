# Decisions

Short architecture decision records. Add new entries at the bottom; never rewrite accepted
ones, supersede them instead.

## ADR-001: Backend Pydantic models own the wire format

- **Status:** accepted (2026-10-28)
- **Context:** The backend (Python) and frontend (TypeScript) share event, graph and health
  types. Generating TS from JSON Schema needs another toolchain; hand-written mirrors drift.
- **Decision:** Pydantic models extending `WireModel` are the source of truth. `make schema`
  exports their JSON Schema to `frontend/src/api/schema.json` (committed). The TS types are
  written by hand; a backend test fails when the committed schema is stale, and a frontend test
  checks the TS enums (event types, agent names, edge kinds) against it.
- **Consequences:** Readable, TSDoc'd TS types and no extra dependency. A field added on one
  side only is caught for enums but not yet for every field; revisit with codegen if drift bites.

## ADR-002: SSE with `seq` ids for the event stream

- **Status:** accepted (2026-10-28)
- **Context:** The dashboard needs a one-way, ordered, live stream of agent events that
  survives reconnects. WebSockets are bidirectional and need their own resume logic.
- **Decision:** `GET /runs/{run_id}/events` streams SSE. Each frame's `id` is the event's
  per-run `seq` and its `event` name is the event `type`. On reconnect the browser sends
  `Last-Event-ID`; the source may use it to replay, and the endpoint drops anything at or
  below it regardless. Implemented with `StreamingResponse`, no SSE library.
- **Consequences:** Native `EventSource` reconnects for free. Event sources must assign
  strictly increasing `seq` per run and be able to replay from an offset.

## ADR-003: Async component interfaces behind name registries

- **Status:** accepted (2026-10-28)
- **Context:** The Planner must combine any parser, chunker, embedder and retriever from a
  config, and several of them (API parsers, semantic chunkers, API embedders) do I/O.
- **Decision:** Each kind has one ABC with async methods and one `Registry[T]`. Implementations
  declare a stable `name` and a frozen Pydantic `config_model`, and register with a decorator.
  `registry.create(name, config)` validates the config and builds the instance.
- **Consequences:** CPU-bound implementations must offload work (`asyncio.to_thread`) to keep
  the event loop free. Registry names appear in benchmark results, so renaming one is a
  breaking change.

## ADR-004: Every backend route lives under `/api`

- **Status:** accepted (2026-10-28)
- **Context:** The backend served `/health` and `/runs/{id}/...` at the root, and the frontend
  routes `/runs/:runId/map` and `/runs/:runId/results` share that `/runs` prefix. The Vite
  proxy needed one rule per endpoint plus a regex to keep the app's pages out of it, and a
  single-origin production deploy would hit the same collision on every deep link.
- **Decision:** One `APIRouter(prefix="/api")` mounts every backend router, and FastAPI's
  OpenAPI routes move to `/api/docs` and `/api/openapi.json`. The frontend owns every other
  path. The dev proxy is a single `/api` rule, and the client prefixes each call with
  `API_PREFIX`, checked against the backend's through `schema.json` (ADR-001). A backend test
  fails if any route, OpenAPI path or old root path answers outside `/api`. The endpoint in
  ADR-002 is now `GET /api/runs/{run_id}/events`; its decision is otherwise unchanged.
- **Consequences:** New endpoints need no proxy or deploy changes, and production can serve
  the built app and the API from one origin with one routing rule. Every API URL gets five
  more characters, and anything outside the app that called the old root paths must move to
  `/api`.

## ADR-005: Local-first, no paid API at runtime

- **Status:** accepted (2026-10-28)
- **Context:** The scaffold defaulted to Anthropic for the agents and OpenAI for embeddings,
  so a benchmark run needed API keys and cost money per run. A benchmark that runs every
  parsing × chunking × embedding × retrieval config on several PDFs makes many calls, and
  results that depend on a hosted model's version are hard to reproduce.
- **Decision:** Runtime providers are local only: Ollama (Qwen) for the LLM and BGE-M3 through
  sentence-transformers for embeddings. `Settings` keeps `LLM_PROVIDER` and
  `EMBEDDING_PROVIDER`, and components still go through them (AGENTS.md invariant 4), but the
  only accepted values are `ollama` and `sentence-transformers`. The `anthropic` and `openai`
  SDKs are no longer dependencies. Claude Code is a development tool for working on the repo;
  nothing in `backend/` or `frontend/` calls it.
- **Consequences:** A run costs nothing and works offline once the models are pulled, and
  pinned local models make results reproducible. Setup needs Ollama running and a few GB of
  model downloads; CPU-only machines run slower. Local models grade and generate less well
  than hosted ones, so the Judge's LLM grades need calibration. Adding a hosted provider later
  means a new ADR that supersedes this one.

## ADR-006: Interfaces are frozen early; changing one takes a new ADR

- **Status:** accepted (2026-10-28)
- **Context:** The pipeline components, the LLM provider, the agents, the corpus manifest and
  the evaluation code will be filled in over many PRs, often by coding agents working in
  parallel. If each PR adjusts the interfaces it touches, the pieces stop fitting together and
  benchmark results stop being comparable across PRs.
- **Decision:** Every planned module exists now as a typed stub: Pydantic models, ABCs and
  function signatures with Google-style docstrings stating the contract, and bodies that raise
  `NotImplementedError`. Those signatures, model fields and docstring contracts are frozen.
  An implementation PR fills in bodies and may add private helpers, new registered
  implementations, or optional config fields with defaults. Removing or renaming a field,
  changing a signature or a documented behaviour (a metric's definition, a model's
  validation rule) needs a new ADR in the same PR that says what changes and why, and the
  matching update to AGENTS.md, `make schema` output and tests.
- **Consequences:** Implementation PRs stay small and parallel, and the architecture is
  readable before it works. A wrong early guess costs an ADR rather than a quiet edit, which is
  the point: the change is recorded. Stubs that turn out to be unneeded are removed the same
  way.

## ADR-007: Manual downloads for gated corpus documents

- **Status:** accepted (2026-10-29). Amends the `CorpusEntry` interface frozen by ADR-006.
- **Context:** Some corpus documents cannot be fetched by a script without getting around a
  gate: Amundi's ETF documents sit behind an investor-profile disclaimer, totalenergies.com
  answers automated requests with 403, and NVIDIA's 10-Q has no direct PDF link. Working
  around a gate is not acceptable, but those documents (French text, fund factsheets, KIDs)
  are part of what the benchmark has to cover.
- **Decision:** `CorpusEntry` gets `download: auto | manual`. An `auto` entry needs `url` and
  `sha256`. A `manual` entry has no `url`; it needs `source_page` and a one-line
  `instructions`, and may leave `sha256` empty until a person has downloaded and inspected the
  file. `pages` and `properties` become optional and are required once `sha256` is set. The
  manifest file is a `CorpusManifest` (`documents`, unique ids). `ensure_document` takes the
  HTTP client as a keyword argument (so tests mock it) and returns whether it downloaded. For
  manual entries, `make corpus` only verifies a file a person saved under the expected name,
  prints the instructions for every missing one, and exits non-zero. The
  `DocumentProperties.scanned` description now says "scanned images, any text layer from OCR",
  since most public scans carry an OCR layer.
- **Consequences:** Every corpus document is still pinned by checksum, and nothing is fetched
  in a way the publisher blocks. A fresh clone cannot reach a complete corpus with one command:
  someone downloads the manual files once, and benchmarks that need them fail loudly until
  then. Unpinned manual entries are visible in the manifest (`sha256: ""`) and in
  `make corpus` output.

## ADR-008: Page ranges and derived image-only corpus files

- **Status:** accepted (2026-10-29). Amends the `CorpusEntry` interface (ADR-006, ADR-007).
- **Context:** The 1920 Federal Reserve report has 645 pages, far more than a benchmark run
  needs, and its scan carries a 2009 OCR text layer, so text-layer parsers read that old OCR
  and never face a real scan. Comparing OCR parsers needs the same pages with no text layer at
  all. That file cannot be downloaded from anywhere; it has to be generated, and committing it
  is out of the question (redistribution rights, as for every corpus PDF).
- **Decision:** `CorpusEntry` gets an optional `page_range` (`"20-31,141-154,163-176"`:
  1-based, inclusive, ascending, disjoint, within `pages`). The pinned file stays whole; the
  benchmark uses only the selected pages (`CorpusEntry.selected_pages()`). A third mode,
  `download: derived`, with a `derivation` (`kind: image_only`, `source`, `dpi`), describes a
  file that `make corpus` generates into `data/corpus/derived/` from its source's selected
  pages: grayscale renders, one JPEG image per page, no text, fonts or vector content. A
  derived entry has no `sha256`, since its bytes depend on the pypdfium2 and Pillow versions.
  Instead the file stores a record of its source checksum, pages and dpi in its PDF
  `Keywords` and is regenerated when the record differs. It declares `pages` (validated
  against its source's selection) and `properties`, and no `page_range` of its own.
  `sha256` now defaults to empty. `sync_corpus` takes the derived directory, and
  `ensure_document` refuses derived entries.
- **Consequences:** The FRASER report costs 40 pages of benchmark time instead of 645, and OCR
  parsers can be compared on a true scan of the same pages a text-layer parser reads. Derived
  files are reproducible from pinned sources but not byte-identical across library versions,
  so results that depend on their exact pixels name the library versions from `uv.lock`.
  pypdfium2 and Pillow become runtime dependencies (permissive licenses; PyMuPDF, AGPL, was
  avoided).

## ADR-009: Pipeline interfaces that components and scoring can be built on

- **Status:** accepted (2026-12-24). Amends the interfaces frozen by ADR-006.
- **Context:** An audit before the first component found stubs that cannot be implemented as
  frozen, or that would give misleading scores. A retriever has no way to receive vectors, so
  dense and hybrid retrieval cannot be built. ADR-008's page range never reaches a parser.
  Tables lose their structure and headings their level before the chunker sees them. At a fixed
  k, a chunker with larger chunks retrieves more text and wins for that reason alone. Requiring
  one contiguous run of tokens rejects a correctly extracted table whose cells are separated by
  markup. Averages alone cannot tell a real difference from noise.
- **Decision:**
  - *Embeddings:* `Retriever.index` and `search` take optional vectors, and retrievers that need
    them set `uses_embeddings`. The Worker does the embedding. `PipelineConfig.embedder` may be
    None. The sentence-transformers model is loaded once per process, not once per instance.
  - *Pages:* `Parser.parse` takes `pages`; the workflow state and the inputs of the Profiler, QA
    Generator and Worker carry it.
  - *Provenance:* `DocumentElement` gets `html` (tables) and `level` (headings), `Chunk` gets
    `page_end`. Hierarchical chunkers return the chunks to retrieve, with the parent's text in
    their metadata.
  - *Matching:* a chunk contributes the longest common subsequence of tokens instead of one
    contiguous run, contributions of several retrieved chunks add up, and page tolerance applies
    to every page a chunk spans.
  - *Scoring:* `recall_at_tokens` is the ranking metric. The @k metrics stay for comparison with
    other work. `RetrievalScores` keeps the scores of each question. nDCG is defined per passage
    and capped at 1. `RankedConfig.tied_with_best` marks configs that a paired bootstrap cannot
    separate from the first.
  - *Events:* the Planner, QA Generator and Judge inputs get `run_id`, which every event needs.
  - *Validation:* `ks` and token budgets are at least 1, and config ids are unique in a plan.
- **Consequences:** Every retriever in the plan can be built, and BM25 pipelines need no model.
  Embedding outside the retriever lets workers share vectors later. Matching with gaps is more
  permissive: a long chunk can hold a short passage's words in order by accident, so
  `min_coverage` has to be checked against hand-labelled matches before results are published.
  Small question sets will often report ties, which is the honest result.

## ADR-010: A passage match must be dense, not only in order

- **Status:** accepted (2026-12-24). Amends the matching rule of ADR-009.
- **Context:** ADR-009 let a chunk contribute the longest common subsequence of its tokens and a
  passage's, and warned that this could match by accident. Measured on three software licences
  (dense, repetitive legal English, 400-word pages), it does: with passages of 8 to 50 words and
  `min_coverage` 0.5, up to ten nearby chunks that do not contain the passage still covered it
  in 50% to 92% of cases, because their common words added up. Raising `min_coverage` to 0.8
  still left up to 23%, and would reject passages split between chunks.
- **Decision:** A chunk contributes its best local alignment with the passage (Smith-Waterman:
  1 per matching token, -1 per different, missing or extra one). Contributions of fewer than 4
  tokens are ignored unless they cover the passage alone. Merging, page tolerance and the
  default `min_coverage` of 0.5 stay as in ADR-009.
- **Consequences:** In the same setting, false matches fall to 0% to 6% for passages of 20 to 50
  words, and 98% to 100% of the true ones are still found when 10% to 15% of the chunk's words
  are altered. Passages of 8 words still match by accident in 9% to 15% of cases, partly because
  licences repeat phrases, so golden passages should be at least 15 to 20 words where the
  document allows it.

  On three corpus documents (ECB bulletin, 1920 Federal Reserve report, NVIDIA slides) other
  chunks matched more often: 0% to 27% for passages of 20 to 40 words. The ECB and NVIDIA
  matches inspected were text the document repeats, such as running headers and footnotes, so
  golden passages should avoid those. Passages taken from pypdf's text were found in
  pdfplumber's in at least 97% of cases for ECB and NVIDIA, but only 32% to 51% for the 1920
  report: its scanned tables come out by columns in one parser and by rows in the other, and
  this rule does not match those.

## ADR-011: Agents get the LLM and their event publisher from the run's context

- **Status:** accepted (2026-12-24). Amends the `run_*` signatures frozen by ADR-006.
- **Context:** Agent nodes take only their input model, so they have no way to reach an
  `LLMProvider` or to publish events. Both change per run and must be replaced by fakes in tests.
  The event schema leaves open who numbers events and when a run's stream ends.
- **Decision:**
  - *Context:* an `AgentContext` (the LLM and the event publisher) is given to the graph as
    LangGraph's runtime context: `StateGraph(WorkflowState, context_schema=AgentContext)`, then
    `ainvoke(state, context=...)`. Node signatures do not change: a node reads it with
    `get_runtime(AgentContext)` and passes it on. `run_*` functions take it as a second
    parameter, so a test calls them directly with fakes.
  - *Numbering:* the event bus assigns `seq` when an event is published, from 0 and per run.
    Agents never choose it. One bus serves every run of the process, keyed by `run_id`.
  - *Order:* an agent emits `agent_started`, any `tool_call` and `progress`, its `handoff`, then
    `result` or `error`. A `handoff` therefore comes before the `result` that closes the agent.
  - *Failures:* an agent that raises emits `error` with `recoverable` false and the run stops. A
    failing worker emits `error` with `recoverable` true and the run goes on.
  - *End of a run:* the Reporter's `result`, or an `error` with `recoverable` false, is the last
    event. The code that started the run then closes it on the bus, which ends the streams.
- **Rejected:** *Closures built in `build_workflow`* would need one graph per run and nodes that
  cannot be imported on their own. *`config["configurable"]`* is an untyped dictionary. *A
  module-level registry* is global state that parallel tests and runs would share. *A new
  `run_finished` event* would change the contract for something the last event already says.
- **Consequences:** The graph is built once and serves every run. Agents can be tested without
  LangGraph. `build_run_graph` is unaffected. Calling a node outside a graph fails, so tests
  use `run_*` or a compiled graph.

## ADR-012: Rerankers are a component kind, page-image retrieval is a retriever

- **Status:** accepted (2026-12-24). Extends the component model of ADR-003 and ADR-006.
- **Context:** Two additions do not fit the four component kinds. A cross-encoder reranker
  reorders another retriever's results. ColPali retrieves page images, while retrievers receive
  text `Chunk`s.
- **Decision:**
  - *Rerankers* get their own package and registry, `rerankers/` and `reranker_registry`, with one
    async method: `rerank(query, hits)` returns the same hits, rescored and best first.
    `PipelineConfig` gets `reranker` (None by default), `reranker_options` and
    `rerank_candidates`, the number of hits retrieved for it.
  - *Page images:* ColPali is a `Retriever` that sets `uses_page_images`. The Worker then renders
    the document's pages once and passes them with `set_page_images` before `index`. It runs on
    chunks that hold one page each, from a `page` chunker, so its hits have text and a page and
    are matched and scored like any other.
  - *Planner grid:* rerankers multiply the grid only when asked for; the default is None alone.
    A retriever with `uses_page_images` is only paired with the `page` chunker.
- **Rejected:** *A reranker as a retriever wrapper*: every reranker and retriever pair would need
  a name, or a retriever nested in another's options, which the registries cannot validate.
  *Images inside `Chunk`*: every chunker would have to carry them for one retriever.
- **Consequences:** Existing configs, retrievers and results stay valid, since every new field has
  a default. The Worker gets two more steps. Whole-page chunks spend a token budget quickly, which
  is a real cost of page retrieval and should show in the ranking.

## ADR-013: Runs are saved as files, one folder each

- **Status:** accepted (2026-12-24). Extends ADR-011, whose event bus stays in memory.
- **Context:** Events and results lived in memory, so a restart lost every run. `make dev`
  restarts the backend at each code change, and a run with an LLM can take very long.
- **Decision:**
  - *Layout:* `RUN_DIR` (`data/runs/`, gitignored) holds a folder per run: `run.json` with its
    document and start time, `events.jsonl` with one event per line, and `state.json`, the final
    `WorkflowState`.
  - *Writing:* events are appended while the run goes on. `state.json` is written once, under
    another name first, so it is whole or absent. A write that fails is logged and the run goes on.
  - *Reading:* the runs of the current process come from memory, older ones from their folder. The
    event stream replays `events.jsonl` with the same `seq`, so `Last-Event-ID` still works.
  - *Runs cut short:* a saved run without a final event failed. Reading it adds an `error` event
    that says so.
- **Rejected:** *SQLite*: the results are one nested document that is always read whole, and
  nothing queries across runs yet. *LangGraph checkpoints*: they serve to resume a graph, need one
  more package, and don't hold the events. *Only the final state*: a failed run would leave no
  trace.
- **Consequences:** A run can be copied, read or deleted as a folder. When `WorkflowState`
  changes, older results may become unreadable: the API then answers 409 and asks to run again.
  Nothing deletes old runs. Results hold every retrieved passage, so they contain text from the
  document and stay on the machine.

## ADR-014: A table is matched by its numbers, in any order

- **Status:** accepted (2026-12-24). Extends the matching rule of ADR-010.
- **Context:** ADR-010 needs the words of a passage in the same order. Parsers read a scanned
  table by rows or by columns, so on the tables of the 1920 Federal Reserve report a passage
  taken from one parser was found in the other's text in 0% of cases. A question on such a
  table would reward the parser its passage was copied from, not the pipeline that found it.
- **Decision:** A passage is a table when a quarter of its tokens are precise numbers, with at
  least 4 distinct ones. It is then also covered when the chunks hold 80% of those numbers
  (or `min_coverage` if higher), in any order. A chunk contributes when it holds at least 4. A
  precise number has 3 significant digits or more and is not a year. The page tolerance and
  the way chunks add up do not change, and the rule of ADR-010 still applies to every passage.
- **Consequences:** Measured on 300 passages of 25 words per document, chunks of 150 words, pypdf
  against pdfplumber:

  | Tables of | Found before | Found after | False matches before | After |
  | --- | --- | --- | --- | --- |
  | 1920 Federal Reserve report (scan) | 0% | 90% | 0.3% | 0.3% |
  | ECB bulletin | 98% | 100% | 0.7% | 0.7% |

  False matches are counted on up to 10 nearby chunks that do not contain the passage. Text
  passages are matched as before. Tables of small or round numbers, or of words, still need the
  same reading order.
- **Rejected:** *Every word in any order*: common words add up to a passage, which ADR-010 fixed.
  *70% of the numbers*: finds 96% on the scan, but tables of similar rates start to match by
  accident. *Rebuilding rows from cell positions*: scans often have none. *Marking tables in the
  golden set*: the numbers already tell, and questions written by the LLM would need it too.

## ADR-015: Over several documents, each document weighs the same

- **Status:** accepted (2026-12-25). Extends the ranking of ADR-009.
- **Context:** One document has too few questions to separate most pipelines, so `make bench`
  ranks them over several. Golden sets have very different sizes: pooling all the questions would
  let the longest set decide alone.
- **Decision:**
  - *Score:* a pipeline's overall score is the mean of its scores on each document. A document
    with 20 questions counts as much as one with 85.
  - *Ties:* the paired bootstrap draws questions within each document, then averages the
    documents' mean differences. It uses the questions of every document and the same weights as
    the score.
  - *Failures:* a pipeline that failed on one document is listed but not ranked, since its mean
    would be over other questions. A document on which no pipeline was scored doesn't count.
- **Rejected:** *Pooling the questions*: simplest and least noisy, but it ranks pipelines for the
  documents with the most questions. *Averaging ranks*: a rank hides how far apart scores are, and
  most of them are ties. *Drawing the documents too*: it would tell whether a result holds for
  other documents, but needs far more than a handful of them.
- **Consequences:** A document with few questions adds noise, since each of its questions weighs
  more. That can keep pipelines tied that a larger set alone would separate. The result is about
  the documents benchmarked, not about PDFs in general, so the report keeps a column per document.
