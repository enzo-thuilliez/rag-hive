"""Data passed between pipeline stages: parsed documents, chunks and retrieval hits.

Chunks keep their provenance (page, element type, parent, bounding box, parser) so the Judge
and the dashboard can trace every retrieved passage back to where it came from in the PDF.
"""

from pathlib import Path
from typing import Literal, Self

from pydantic import Field, JsonValue, model_validator

from rag_hive.core.wire import WireModel

type ElementType = Literal[
    "text", "heading", "list", "table", "image", "caption", "code", "formula"
]
"""Kind of document element a piece of text was extracted from."""


class BoundingBox(WireModel):
    """Rectangle on a page, in PDF points, origin at the top-left corner."""

    x0: float
    y0: float
    x1: float
    y1: float


class DocumentElement(WireModel):
    """One structural element extracted by a parser (a paragraph, a table, an image...)."""

    text: str
    page: int = Field(ge=1, description="1-based page number.")
    element_type: ElementType
    bbox: BoundingBox | None = None
    html: str | None = Field(
        default=None, description="A table as an HTML `<table>`, when the parser keeps structure."
    )
    level: int | None = Field(
        default=None, ge=1, description="Depth of a heading: 1 for the top level."
    )


class ParsedDocument(WireModel):
    """Output of a `Parser`: the document as an ordered list of elements."""

    source_path: Path
    parser: str = Field(description="Registry name of the parser that produced this document.")
    elements: list[DocumentElement]
    metadata: dict[str, JsonValue] = Field(default_factory=dict)


class Chunk(WireModel):
    """Output of a `Chunker`: a unit of text to embed and retrieve, with its provenance."""

    id: str
    text: str
    page: int = Field(ge=1, description="1-based page the chunk starts on.")
    page_end: int | None = Field(
        default=None, description="Page the chunk ends on. None: the page it starts on."
    )
    element_type: ElementType
    parent_id: str | None = Field(
        default=None, description="Id of the enclosing chunk, for hierarchical chunking."
    )
    bbox: BoundingBox | None = None
    parser: str = Field(description="Registry name of the parser the text came from.")
    metadata: dict[str, JsonValue] = Field(default_factory=dict)

    @property
    def last_page(self) -> int:
        """Page the chunk ends on."""
        return self.page if self.page_end is None else self.page_end

    @model_validator(mode="after")
    def _check_page_order(self) -> Self:
        """A chunk cannot end before it starts."""
        if self.last_page < self.page:
            msg = f"chunk {self.id} ends on page {self.page_end}, before page {self.page}"
            raise ValueError(msg)
        return self


class ScoredChunk(WireModel):
    """Output of a `Retriever`: a chunk and its relevance score (higher is better)."""

    chunk: Chunk
    score: float
