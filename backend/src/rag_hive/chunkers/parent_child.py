"""Parent-child chunker: small chunks to search, each pointing at a larger one to read."""

from typing import Self

from pydantic import Field, model_validator

from rag_hive.chunkers._words import (
    SizedChunkerConfig,
    build_chunk,
    join_words,
    split_words,
    windows,
)
from rag_hive.chunkers.base import Chunker, chunker_registry
from rag_hive.core.models import Chunk, ParsedDocument


class ParentChildConfig(SizedChunkerConfig):
    """Sizes of the two levels. `size` and `overlap` are the children's."""

    size: int = Field(default=128, ge=1, description="Longest child, in words.")
    overlap: int = Field(default=16, ge=0, description="Words repeated from the previous child.")
    parent_size: int = Field(default=512, ge=1, description="Longest parent, in words.")

    @model_validator(mode="after")
    def _check_parent_size(self) -> Self:
        """A child has to fit in its parent."""
        if self.parent_size < self.size:
            msg = f"parent_size ({self.parent_size}) must be at least size ({self.size})"
            raise ValueError(msg)
        return self


@chunker_registry.register
class ParentChildChunker(Chunker):
    """Cuts the document into parents that don't overlap, then each parent into children.

    Only children are returned. Each has its parent's id in `parent_id` and its text in the
    `parent_text` metadata. No child crosses from one parent into the next.
    """

    name = "parent-child"
    config_model = ParentChildConfig
    config: ParentChildConfig

    async def chunk(self, document: ParsedDocument) -> list[Chunk]:
        """Split `document` into children. See `Chunker.chunk`."""
        chunks: list[Chunk] = []
        parents = windows(split_words(document.elements), self.config.parent_size, overlap=0)
        for number, parent in enumerate(parents, start=1):
            parent_text = join_words(parent)
            chunks += [
                build_chunk(
                    f"p{number}-c{position}",
                    child,
                    document.parser,
                    parent_id=f"p{number}",
                    metadata={"parent_text": parent_text},
                )
                for position, child in enumerate(
                    windows(parent, self.config.size, self.config.overlap), start=1
                )
            ]
        return chunks
