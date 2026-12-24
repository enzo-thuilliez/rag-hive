"""Worker: runs one pipeline config end to end. The Planner's grid fans out to one per config."""

from pathlib import Path
from typing import TypedDict

from langgraph.runtime import get_runtime
from pydantic import Field

from rag_hive.agents.context import AgentContext, AgentEmitter
from rag_hive.benchmark.models import PipelineConfig, QuestionRetrieval
from rag_hive.core.data import DataModel
from rag_hive.evaluation.golden import GoldenQuestion
from rag_hive.events.schema import AgentName


class WorkerInput(DataModel):
    """One worker's task, sent to it with LangGraph's `Send` rather than read from the state."""

    run_id: str
    worker_id: str = Field(description="Instance id in events, e.g. `worker-3`.")
    config: PipelineConfig
    pdf_path: Path
    pages: list[int] | None = Field(
        default=None, description="1-based pages to read. None: the whole PDF."
    )
    questions: list[GoldenQuestion]
    top_k: int = Field(ge=1, description="Fewest chunks to retrieve: the largest k scored.")
    min_tokens: int = Field(
        ge=1, description="Fewest normalized tokens to retrieve: the largest budget scored."
    )


class WorkerOutput(DataModel):
    """Everything one config produced, or why it failed."""

    config_id: str
    worker_id: str
    retrievals: list[QuestionRetrieval] = Field(default_factory=list)
    chunk_count: int = Field(default=0, ge=0)
    parse_seconds: float = Field(default=0, ge=0)
    index_seconds: float = Field(default=0, ge=0)
    error: str | None = Field(
        default=None, description="Set when the pipeline failed; other workers carry on."
    )


class WorkerUpdate(TypedDict):
    """State keys the Worker node writes. `worker_outputs` is appended to, not replaced."""

    worker_outputs: list[WorkerOutput]


async def run_worker(inp: WorkerInput, context: AgentContext) -> WorkerOutput:
    """Parse, chunk, embed, index, then retrieve chunks for every question.

    Embeds chunks and queries only when the retriever sets `uses_embeddings`. Retrieves at least
    `top_k` chunks per question, and more until they hold `min_tokens` tokens or the index is
    exhausted, so small chunks can fill a token budget too.

    Stages that other workers of the run also need are shared (`PipelineRunner`).

    Builds each component with `registry.create(name, options)`. A failure is caught, emitted
    as an `error` event and returned in `WorkerOutput.error` (AGENTS.md principle 5).
    """
    emitter = AgentEmitter(
        context.events, inp.run_id, AgentName.WORKER, inp.worker_id, AgentName.QA_GENERATOR.value
    )
    config = inp.config
    parts = [config.parser, config.chunker, config.embedder, config.retriever]
    try:
        with emitter.working(" / ".join(filter(None, parts)), recoverable=True) as emit:
            for tool, options in (
                (config.parser, config.parser_options),
                (config.chunker, config.chunker_options),
                (config.embedder, config.embedder_options),
                (config.retriever, config.retriever_options),
            ):
                if tool is not None:
                    emit.tool_call(tool, options)
            run = await context.runner(inp.pdf_path, inp.pages).run(
                config,
                inp.questions,
                top_k=inp.top_k,
                min_tokens=inp.min_tokens,
                on_progress=emit.progress,
            )
            output = WorkerOutput(config_id=config.id, worker_id=inp.worker_id, **dict(run))
            emit.handoff(AgentName.JUDGE, "Every question was searched")
            emit.result(
                f"{len(run.retrievals)} questions searched in {run.chunk_count} chunks",
                {
                    "configId": config.id,
                    "chunkCount": run.chunk_count,
                    "parseSeconds": run.parse_seconds,
                    "indexSeconds": run.index_seconds,
                },
            )
    except Exception as error:  # noqa: BLE001 -- a failing worker must not stop the others
        reason = str(error) or type(error).__name__
        return WorkerOutput(config_id=config.id, worker_id=inp.worker_id, error=reason)
    return output


async def worker_node(state: WorkerInput) -> WorkerUpdate:
    """LangGraph node: run one config and append its output to `worker_outputs`."""
    context = get_runtime(AgentContext).context
    return {"worker_outputs": [await run_worker(state, context)]}
