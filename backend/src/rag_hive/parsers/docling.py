"""Docling parser: headings, lists and tables found by local layout models (ADR-005).

Docling brings PyTorch, so it is an optional extra: `uv sync --extra docling`. It is only
imported when a document is parsed, and downloads its models on first use.
"""

import asyncio
import importlib
from collections.abc import Iterable, Iterator, Sequence
from functools import cache
from pathlib import Path
from threading import Lock
from typing import Protocol, cast

from pydantic import Field
from pypdf import PdfReader

from rag_hive.core.component import missing_extra
from rag_hive.core.models import BoundingBox, DocumentElement, ElementType, ParsedDocument
from rag_hive.parsers._pages import select_pages
from rag_hive.parsers.base import Parser, ParserConfig, parser_registry

_TYPES: dict[str, ElementType] = {
    "caption": "caption",
    "code": "code",
    "document_index": "table",
    "formula": "formula",
    "list_item": "list",
    "picture": "image",
    "section_header": "heading",
    "table": "table",
    "title": "heading",
}
"""Element type by docling label. Any other label is text."""

_lock = Lock()
"""Held while models load or run, so parallel workers load them once and take turns."""


class DoclingNotInstalledError(RuntimeError):
    """The `docling` extra is not installed."""


class DoclingConversionError(RuntimeError):
    """Docling could not read some of the pages."""


class _Box(Protocol):
    """The part of docling's `BoundingBox` used here."""

    l: float  # noqa: E741 -- docling's name
    t: float
    r: float
    b: float

    def to_top_left_origin(self, page_height: float) -> "_Box": ...


class _Provenance(Protocol):
    """Where an item is."""

    page_no: int
    bbox: _Box


class _Item(Protocol):
    """An item of the document. Its other attributes depend on its label."""

    label: str
    prov: Sequence[_Provenance]


class _Heading(_Item, Protocol):
    """A section header."""

    level: int


class _Cell(Protocol):
    """A table cell."""

    text: str


class _TableData(Protocol):
    """The cells of a table, by row. A cell that spans columns is repeated."""

    grid: Sequence[Sequence[_Cell]]


class _Table(_Item, Protocol):
    """A table."""

    data: _TableData

    def export_to_html(self, doc: "_Document") -> str: ...


class _Size(Protocol):
    """Size of a page in points."""

    height: float


class _Page(Protocol):
    """A page of the document."""

    size: _Size


class _Document(Protocol):
    """The part of `DoclingDocument` used here."""

    pages: dict[int, _Page]

    def iterate_items(self) -> Iterable[tuple[_Item, int]]: ...


class _Error(Protocol):
    """Something that went wrong on a page."""

    error_message: str


class _Result(Protocol):
    """The part of `ConversionResult` used here."""

    status: str
    errors: Sequence[_Error]
    document: _Document


class _Converter(Protocol):
    """The part of `DocumentConverter` used here."""

    def convert(self, source: Path, *, page_range: tuple[int, int]) -> _Result: ...


class DoclingConfig(ParserConfig):
    """Which models to run."""

    table_structure: bool = Field(
        default=True, description="Find the rows and columns of tables. Slower."
    )


@parser_registry.register
class DoclingParser(Parser):
    """Headings, lists, tables, captions and formulas in reading order, found by layout models.

    The slowest parser, best with a GPU. Page headers and footers are left out. It reads the text
    layer and does no OCR, so a scanned page gives nothing. The models are loaded once per process.
    """

    name = "docling"
    config_model = DoclingConfig
    config: DoclingConfig

    @classmethod
    def missing(cls) -> str | None:
        """Return how to install Docling, if it is missing."""
        return missing_extra("docling", "docling")

    async def parse(self, path: Path, pages: Sequence[int] | None = None) -> ParsedDocument:
        """Parse the file in a worker thread. See `Parser.parse`.

        Raises:
            FileNotFoundError: If `path` does not exist.
            ValueError: If `pages` names a page the file does not have.
            DoclingNotInstalledError: If the `docling` extra is missing.
            DoclingConversionError: If docling failed on some of the pages.
        """
        return await asyncio.to_thread(self._parse, path, pages)

    def _parse(self, path: Path, pages: Sequence[int] | None) -> ParsedDocument:
        with PdfReader(path) as reader:
            page_count = len(reader.pages)
        elements: list[DocumentElement] = []
        for page_range in _ranges(select_pages(pages, page_count)):
            with _lock:
                converter = _load_converter(table_structure=self.config.table_structure)
                result = converter.convert(path, page_range=page_range)
            if result.status != "success":
                # A partial result would look like a parser that misses text.
                reasons = "; ".join(error.error_message for error in result.errors)
                msg = f"docling failed on pages {page_range[0]}-{page_range[1]}: {reasons}"
                raise DoclingConversionError(msg)
            elements += _elements(result.document)
        return ParsedDocument(
            source_path=path,
            parser=self.name,
            elements=elements,
            metadata={"page_count": page_count},
        )


def _ranges(pages: Sequence[int]) -> Iterator[tuple[int, int]]:
    """Group pages into runs of consecutive numbers, since docling only takes a range."""
    start = previous = None
    for page in pages:
        if start is None or previous is None or page != previous + 1:
            if start is not None and previous is not None:
                yield start, previous
            start = page
        previous = page
    if start is not None and previous is not None:
        yield start, previous


def _elements(document: _Document) -> Iterator[DocumentElement]:
    """Turn docling's items into elements. Items without text are left out."""
    for item, _ in document.iterate_items():
        if not item.prov:
            continue
        where = item.prov[0]  # An item cut by a page break starts on the first one.
        kind = _TYPES.get(item.label, "text")
        text, html, level = str(getattr(item, "text", "")), None, None
        if kind == "table":
            table = cast("_Table", item)
            text = "\n".join(
                " | ".join(cell.text.replace("\n", " ").strip() for cell in row)
                for row in table.data.grid
            )
            html = table.export_to_html(document)
        elif item.label == "title":
            level = 1
        elif kind == "heading":
            level = cast("_Heading", item).level + 1  # Below the title, as docling exports it.
        if not text.strip():
            continue
        box = where.bbox.to_top_left_origin(document.pages[where.page_no].size.height)
        yield DocumentElement(
            text=text,
            page=where.page_no,
            element_type=kind,
            bbox=BoundingBox(x0=box.l, y0=box.t, x1=box.r, y1=box.b),
            html=html,
            level=level,
        )


@cache
def _load_converter(*, table_structure: bool) -> _Converter:
    """Prepare docling, once per process for each set of options.

    Raises:
        DoclingNotInstalledError: If docling is missing.
    """
    try:
        converter = importlib.import_module("docling.document_converter")
        models = importlib.import_module("docling.datamodel.base_models")
        options = importlib.import_module("docling.datamodel.pipeline_options")
    except ModuleNotFoundError as error:
        msg = "the docling parser needs an optional dependency: run `uv sync --extra docling`"
        raise DoclingNotInstalledError(msg) from error
    pipeline = options.PdfPipelineOptions(do_ocr=False, do_table_structure=table_structure)
    pdf = converter.PdfFormatOption(pipeline_options=pipeline)
    return cast(
        "_Converter", converter.DocumentConverter(format_options={models.InputFormat.PDF: pdf})
    )
