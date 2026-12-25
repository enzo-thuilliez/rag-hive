"""Dense retriever: ranks chunks by the cosine similarity of their vector and the query's."""

import math
from collections.abc import Sequence
from typing import ClassVar

from rag_hive.core.models import Chunk, ScoredChunk
from rag_hive.retrievers.base import Retriever, RetrieverConfig, retriever_registry


@retriever_registry.register
class DenseRetriever(Retriever):
    """Exact cosine search over an in-memory index: one document has hundreds of chunks."""

    name = "dense"
    uses_embeddings: ClassVar[bool] = True

    def __init__(self, config: RetrieverConfig | None = None) -> None:
        """Start with an empty index."""
        super().__init__(config)
        self._chunks: list[Chunk] = []
        self._vectors: list[list[float]] = []

    async def index(
        self, chunks: Sequence[Chunk], vectors: Sequence[Sequence[float]] | None = None
    ) -> None:
        """Add `chunks` to the index. See `Retriever.index`."""
        if vectors is None or len(vectors) != len(chunks):
            count = "no" if vectors is None else len(vectors)
            msg = f"dense retrieval needs one vector per chunk, got {count} for {len(chunks)}"
            raise ValueError(msg)
        self._vectors += [_unit(vector) for vector in vectors]
        self._chunks += chunks

    async def search(
        self, query: str, k: int, query_vector: Sequence[float] | None = None
    ) -> list[ScoredChunk]:
        """Return the `k` best chunks. See `Retriever.search`. Ties keep index order."""
        if query_vector is None:
            msg = f"dense retrieval needs the query's vector, got none for {query!r}"
            raise ValueError(msg)
        wanted = _unit(query_vector)
        scores = [math.sumprod(vector, wanted) for vector in self._vectors]
        ranked = sorted(range(len(scores)), key=lambda position: -scores[position])
        return [ScoredChunk(chunk=self._chunks[i], score=scores[i]) for i in ranked[: max(k, 0)]]


def _unit(vector: Sequence[float]) -> list[float]:
    """Scale `vector` to length 1. A zero vector stays zero, so it is similar to nothing."""
    length = math.hypot(*vector)
    return [value / length for value in vector] if length else list(vector)
