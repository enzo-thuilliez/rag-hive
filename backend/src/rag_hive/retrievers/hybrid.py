"""Hybrid retriever: fuses the BM25 and dense rankings with reciprocal rank fusion."""

from collections import defaultdict
from collections.abc import Sequence
from typing import ClassVar

from pydantic import Field

from rag_hive.core.models import Chunk, ScoredChunk
from rag_hive.retrievers.base import Retriever, retriever_registry
from rag_hive.retrievers.bm25 import BM25Config, BM25Retriever
from rag_hive.retrievers.dense import DenseRetriever


class HybridConfig(BM25Config):
    """The BM25 parameters, and how the two rankings are fused."""

    rrf_k: int = Field(
        default=60, ge=0, description="Higher: the first ranks weigh less over the next ones."
    )


@retriever_registry.register
class HybridRetriever(Retriever):
    """Scores a chunk by the sum of `1 / (rrf_k + rank)` over the two rankings.

    Only ranks count, since BM25 scores and cosines are not on the same scale. A chunk that
    shares no word with the query has no BM25 rank, only a dense one.
    """

    name = "hybrid"
    config_model = HybridConfig
    config: HybridConfig
    uses_embeddings: ClassVar[bool] = True

    def __init__(self, config: HybridConfig | None = None) -> None:
        """Start with an empty index."""
        super().__init__(config)
        self._size = 0
        self._bm25 = BM25Retriever(BM25Config(k1=self.config.k1, b=self.config.b))
        self._dense = DenseRetriever()

    async def index(
        self, chunks: Sequence[Chunk], vectors: Sequence[Sequence[float]] | None = None
    ) -> None:
        """Add `chunks` to both indexes. See `Retriever.index`."""
        await self._dense.index(chunks, vectors)
        await self._bm25.index(chunks)
        self._size += len(chunks)

    async def search(
        self, query: str, k: int, query_vector: Sequence[float] | None = None
    ) -> list[ScoredChunk]:
        """Return the `k` best chunks. See `Retriever.search`. Ties keep the dense order."""
        dense = await self._dense.search(query, self._size, query_vector)
        bm25 = [hit for hit in await self._bm25.search(query, self._size) if hit.score > 0]
        scores: defaultdict[str, float] = defaultdict(float)
        for ranking in (dense, bm25):
            for rank, hit in enumerate(ranking, start=1):
                scores[hit.chunk.id] += 1 / (self.config.rrf_k + rank)
        ranked = sorted(dense, key=lambda hit: -scores[hit.chunk.id])
        return [
            ScoredChunk(chunk=hit.chunk, score=scores[hit.chunk.id]) for hit in ranked[: max(k, 0)]
        ]
