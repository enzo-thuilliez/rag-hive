"""Semantic chunker: cuts where the meaning changes, according to embeddings."""

import asyncio
import math
from collections.abc import Sequence

from pydantic import Field, JsonValue

from rag_hive.chunkers._words import (
    SizedChunkerConfig,
    join_words,
    section_chunks,
    sentence_starts,
    split_words,
)
from rag_hive.chunkers.base import Chunker, chunker_registry
from rag_hive.config import get_settings
from rag_hive.core.models import Chunk, ParsedDocument
from rag_hive.embedders import embedder_registry


class SemanticChunkerConfig(SizedChunkerConfig):
    """Where to cut, and which embedder compares the sentences."""

    overlap: int = Field(
        default=32, ge=0, description="Words repeated when a passage is too long, not at a cut."
    )
    cut_share: float = Field(
        default=0.1,
        ge=0,
        le=1,
        description="Share of the places between two sentences where the text may be cut: those "
        "where the meaning changes most.",
    )
    window: int = Field(default=2, ge=1, description="Sentences compared on each side of a cut.")
    min_size: int = Field(default=32, ge=1, description="Fewest words before a cut.")
    embedder: str = Field(
        default_factory=lambda: get_settings().embedding_provider,
        description="Registered embedder. Independent of the pipeline's own.",
    )
    embedder_options: dict[str, JsonValue] = Field(default_factory=dict)


@chunker_registry.register
class SemanticChunker(Chunker):
    """Splits where similarity between neighbouring sentences drops, using an embedding model.

    Each place between two sentences is scored by the cosine similarity of the sentences just
    before and just after it. The `cut_share` lowest are cuts, unless the chunk would be shorter
    than `min_size` words. What is still longer than `size` is split like `recursive` does.
    """

    name = "semantic"
    config_model = SemanticChunkerConfig
    config: SemanticChunkerConfig

    @classmethod
    def missing(cls) -> str | None:
        """Return what the default embedder needs."""
        return embedder_registry.get(get_settings().embedding_provider).missing()

    async def chunk(self, document: ParsedDocument) -> list[Chunk]:
        """Split `document` by meaning. See `Chunker.chunk`."""
        words = split_words(document.elements)
        starts = sentence_starts(words)
        ends = [*starts[1:], len(words)]
        sentences = [join_words(words[start:end]) for start, end in zip(starts, ends, strict=False)]
        cuts: list[int] = []
        if len(sentences) > 1:
            embedder = embedder_registry.create(self.config.embedder, self.config.embedder_options)
            vectors = await embedder.embed_documents(sentences)
            changes = await asyncio.to_thread(
                _changes, vectors, self.config.window, self.config.cut_share
            )
            for sentence in changes:
                previous = cuts[-1] if cuts else 0
                if starts[sentence] - previous >= self.config.min_size:
                    cuts.append(starts[sentence])
        return section_chunks(words, cuts, self.config, document.parser)


def _changes(vectors: Sequence[Sequence[float]], window: int, share: float) -> list[int]:
    """Return the sentences that differ most from those before them, in document order."""
    similarity = {
        index: _cosine(
            _sum(vectors[max(index - window, 0) : index]), _sum(vectors[index : index + window])
        )
        for index in range(1, len(vectors))
    }
    lowest = sorted(similarity, key=lambda index: (similarity[index], index))
    return sorted(lowest[: round(share * len(lowest))])


def _sum(vectors: Sequence[Sequence[float]]) -> list[float]:
    """Add vectors. Their mean points the same way, which is all the cosine needs."""
    return [math.fsum(values) for values in zip(*vectors, strict=True)]


def _cosine(first: Sequence[float], second: Sequence[float]) -> float:
    """Return the cosine similarity, 0 when a vector is null."""
    length = math.hypot(*first) * math.hypot(*second)
    return math.sumprod(first, second) / length if length else 0.0
