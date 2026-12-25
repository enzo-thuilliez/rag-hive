"""Reranker interface and registry (ADR-012)."""

from abc import abstractmethod
from collections.abc import Sequence

from rag_hive.core.component import Component, ComponentConfig
from rag_hive.core.models import ScoredChunk
from rag_hive.core.registry import Registry


class RerankerConfig(ComponentConfig):
    """Options shared by every reranker. Subclass per reranker."""


class Reranker(Component):
    """Reorders the chunks a retriever found."""

    @abstractmethod
    async def rerank(self, query: str, hits: Sequence[ScoredChunk]) -> list[ScoredChunk]:
        """Score `hits` again and sort them.

        Args:
            query: What was searched.
            hits: Chunks found by a `Retriever`, best first.

        Returns:
            The same chunks with their new scores, best first. Ties keep the retriever's order.
        """


reranker_registry: Registry[Reranker] = Registry("reranker")
"""Every registered reranker, by name."""
