"""Worker: runs one pipeline config end to end. The Planner's grid fans out to one per config."""

from pathlib import Path
from typing import TypedDict

from pydantic import Field

from rag_hive.agents.planner import PipelineConfig
from rag_hive.core.data import DataModel
from rag_hive.core.models import ScoredChunk
from rag_hive.evaluation.golden import GoldenQuestion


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


class QuestionRetrieval(DataModel):
    """What the pipeline retrieved for one question."""

    question_id: str
    hits: list[ScoredChunk] = Field(description="Best first.")
    latency_ms: float = Field(ge=0)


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


async def run_worker(inp: WorkerInput) -> WorkerOutput:
    """Parse, chunk, embed, index, then retrieve chunks for every question.

    Embeds chunks and queries only when the retriever sets `uses_embeddings`. Retrieves at least
    `top_k` chunks per question, and more until they hold `min_tokens` tokens or the index is
    exhausted, so small chunks can fill a token budget too.

    Builds each component with `registry.create(name, options)`. A failure is caught, emitted
    as an `error` event and returned in `WorkerOutput.error` (AGENTS.md principle 5).
    """
    raise NotImplementedError


async def worker_node(state: WorkerInput) -> WorkerUpdate:
    """LangGraph node: run one config and append its output to `worker_outputs`."""
    raise NotImplementedError
