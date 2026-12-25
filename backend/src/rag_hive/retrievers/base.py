"""Retriever interface and registry."""

from abc import abstractmethod
from collections.abc import Mapping, Sequence
from typing import ClassVar

from rag_hive.core.component import Component, ComponentConfig
from rag_hive.core.models import Chunk, ScoredChunk
from rag_hive.core.registry import Registry


class RetrieverConfig(ComponentConfig):
    """Options shared by every retriever. Subclass per retriever."""


class Retriever(Component):
    """Indexes chunks, then answers top-k queries over them.

    A retriever never embeds anything itself. The caller embeds chunks and queries once and
    passes the vectors to every retriever that sets `uses_embeddings`.
    """

    uses_embeddings: ClassVar[bool] = False
    """Whether `index` and `search` need vectors. If not, the pipeline has no embedder."""

    uses_page_images: ClassVar[bool] = False
    """Whether `set_page_images` must be called before `index`, on chunks of one page each."""

    def set_page_images(self, images: Mapping[int, bytes]) -> None:
        """Receive the pages as PNG images, by 1-based number.

        Raises:
            TypeError: If the retriever does not use page images.
        """
        del images
        msg = f"the {self.name} retriever does not use page images"
        raise TypeError(msg)

    @abstractmethod
    async def index(
        self, chunks: Sequence[Chunk], vectors: Sequence[Sequence[float]] | None = None
    ) -> None:
        """Add `chunks` to the index.

        Args:
            chunks: The chunks to index.
            vectors: One embedding per chunk, in the same order. Ignored by retrievers that
                don't use embeddings.

        Raises:
            ValueError: If the retriever uses embeddings and `vectors` is missing or does not
                have one vector per chunk.
        """

    @abstractmethod
    async def search(
        self, query: str, k: int, query_vector: Sequence[float] | None = None
    ) -> list[ScoredChunk]:
        """Return up to `k` chunks for `query`, best first.

        Args:
            query: Natural-language question.
            k: Maximum number of results.
            query_vector: The query's embedding. Ignored by retrievers that don't use
                embeddings.

        Raises:
            ValueError: If the retriever uses embeddings and `query_vector` is missing.
        """


retriever_registry: Registry[Retriever] = Registry("retriever")
"""Every registered retriever, by name."""
