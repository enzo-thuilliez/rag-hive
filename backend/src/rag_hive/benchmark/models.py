"""A pipeline to benchmark and what it retrieved."""

from pydantic import Field, JsonValue

from rag_hive.core.data import DataModel
from rag_hive.core.models import ScoredChunk


class PipelineConfig(DataModel):
    """One pipeline to benchmark: a registered component name and options per stage.

    Every name is a key of its registry (`parser_registry`...), and every options mapping is
    validated by that component's `config_model` when the Worker builds it.
    """

    id: str = Field(description="Unique within the run, e.g. `cfg-3`; workers report under it.")
    parser: str
    chunker: str
    embedder: str | None = Field(
        default=None, description="None when the retriever does not use embeddings, e.g. BM25."
    )
    retriever: str
    parser_options: dict[str, JsonValue] = Field(default_factory=dict)
    chunker_options: dict[str, JsonValue] = Field(default_factory=dict)
    embedder_options: dict[str, JsonValue] = Field(default_factory=dict)
    retriever_options: dict[str, JsonValue] = Field(default_factory=dict)
    reranker: str | None = Field(
        default=None, description="Reorders the retriever's first results. None: no reranking."
    )
    reranker_options: dict[str, JsonValue] = Field(default_factory=dict)
    rerank_candidates: int = Field(
        default=50, ge=1, description="How many of the first results are reranked."
    )

    @property
    def components(self) -> list[str]:
        """The names of the components, in the order they run."""
        names = [self.parser, self.chunker, self.embedder, self.retriever, self.reranker]
        return [name for name in names if name is not None]


class QuestionRetrieval(DataModel):
    """What the pipeline retrieved for one question."""

    question_id: str
    hits: list[ScoredChunk] = Field(description="Best first.")
    latency_ms: float = Field(ge=0)


class PipelineRun(DataModel):
    """What one pipeline produced on a document.

    Stages shared with other pipelines are timed once, and count in full for each of them.
    """

    retrievals: list[QuestionRetrieval]
    chunk_count: int = Field(ge=0)
    parse_seconds: float = Field(ge=0)
    index_seconds: float = Field(ge=0, description="Chunking, embedding and indexing.")
