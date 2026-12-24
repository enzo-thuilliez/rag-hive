"""pdfplumber parser: blocks of text with their position, and ruled tables with their structure."""

import asyncio
from collections.abc import Iterator, Sequence
from html import escape
from pathlib import Path
from typing import TYPE_CHECKING

import pdfplumber
from pydantic import Field

from rag_hive.core.models import BoundingBox, DocumentElement, ParsedDocument
from rag_hive.parsers._pages import select_pages
from rag_hive.parsers.base import Parser, ParserConfig, parser_registry

if TYPE_CHECKING:
    from pdfplumber.page import Page
    from pdfplumber.table import Table

type Cells = list[list[str | None]]
"""A table's text by row. None where a row has no cell in that column."""


class PdfplumberConfig(ParserConfig):
    """How lines are grouped into blocks."""

    block_gap: float = Field(
        default=0.8, gt=0, description="Space that starts a new block, in line heights."
    )


@parser_registry.register
class PdfplumberParser(Parser):
    """Text blocks and tables, top to bottom.

    Only tables drawn with straight lines are found, and only if two rows have two filled cells:
    frames around slides, figures and notes are read as text.
    Lines run across the full page width, so columns of a multi-column page get mixed.
    """

    name = "pdfplumber"
    config_model = PdfplumberConfig
    config: PdfplumberConfig

    async def parse(self, path: Path, pages: Sequence[int] | None = None) -> ParsedDocument:
        """Parse the file in a worker thread. See `Parser.parse`.

        Raises:
            FileNotFoundError: If `path` does not exist.
            ValueError: If `pages` names a page the file does not have.
            pdfplumber.utils.exceptions.PdfminerException: If the file is not a readable PDF.
        """
        return await asyncio.to_thread(self._parse, path, pages)

    def _parse(self, path: Path, pages: Sequence[int] | None) -> ParsedDocument:
        elements: list[DocumentElement] = []
        with pdfplumber.open(path) as pdf:
            page_count = len(pdf.pages)
            for number in select_pages(pages, page_count):
                page = pdf.pages[number - 1]
                elements += self._parse_page(page)
                page.close()  # frees the page's objects, which add up over hundreds of pages
        return ParsedDocument(
            source_path=path,
            parser=self.name,
            elements=elements,
            metadata={"page_count": page_count},
        )

    def _parse_page(self, page: "Page") -> list[DocumentElement]:
        """Return the page's tables and the text around them, sorted from the top."""
        found: list[tuple[BoundingBox, DocumentElement]] = []
        areas: list[BoundingBox] = []
        # Curves are never borders, and a vector chart can have tens of thousands of them.
        straight = page.filter(lambda item: item.get("object_type") != "curve")
        for table in sorted(straight.find_tables(), key=_area, reverse=True):
            box = _box(table)
            if any(_overlap(area, box) for area in areas):
                continue  # nested in a table already read
            cells = table.extract()
            if _is_table(cells):
                areas.append(box)
                found.append((box, _table_element(cells, page.page_number, box)))

        def outside_tables(item: dict[str, object]) -> bool:
            return item.get("object_type") != "char" or not any(
                _contains(area, item) for area in areas
            )

        for text, box in self._blocks(page.filter(outside_tables)):
            element = DocumentElement(
                text=text, page=page.page_number, element_type="text", bbox=box
            )
            found.append((box, element))
        return [element for _, element in sorted(found, key=lambda item: item[0].y0)]

    def _blocks(self, page: "Page") -> Iterator[tuple[str, BoundingBox]]:
        """Group the page's lines into blocks separated by vertical space."""
        texts: list[str] = []
        box: BoundingBox | None = None
        for line in page.extract_text_lines(return_chars=False):
            x0, x1, top, bottom = line["x0"], line["x1"], line["top"], line["bottom"]
            if box and top - box.y1 > self.config.block_gap * (bottom - top):
                yield "\n".join(texts), box
                texts, box = [], None
            texts.append(line["text"])
            box = BoundingBox(
                x0=min(x0, box.x0) if box else x0,
                y0=min(top, box.y0) if box else top,
                x1=max(x1, box.x1) if box else x1,
                y1=max(bottom, box.y1) if box else bottom,
            )
        if box:
            yield "\n".join(texts), box


def _box(table: "Table") -> BoundingBox:
    x0, y0, x1, y1 = table.bbox
    return BoundingBox(x0=x0, y0=y0, x1=x1, y1=y1)


def _area(table: "Table") -> float:
    x0, y0, x1, y1 = table.bbox
    return float((x1 - x0) * (y1 - y0))


def _overlap(first: BoundingBox, second: BoundingBox) -> bool:
    """Whether the two boxes share more than an edge."""
    return max(first.x0, second.x0) < min(first.x1, second.x1) and max(first.y0, second.y0) < min(
        first.y1, second.y1
    )


def _contains(area: BoundingBox, item: dict[str, object]) -> bool:
    """Whether the centre of a pdfplumber object is inside `area`."""
    x0, x1, top, bottom = (float(str(item[key])) for key in ("x0", "x1", "top", "bottom"))
    return area.x0 <= (x0 + x1) / 2 < area.x1 and area.y0 <= (top + bottom) / 2 < area.y1


def _is_table(cells: Cells) -> bool:
    """Whether at least two rows have two filled cells."""
    return sum(sum(bool(cell) for cell in row) > 1 for row in cells) > 1


def _table_element(cells: Cells, page: int, bbox: BoundingBox) -> DocumentElement:
    """Build the table's element: a line per row as text, and its structure as HTML."""
    rows = [[(cell or "").replace("\n", " ").strip() for cell in row] for row in cells]
    body = "".join(
        "<tr>" + "".join(f"<td>{escape(cell)}</td>" for cell in row) + "</tr>" for row in rows
    )
    return DocumentElement(
        text="\n".join(" | ".join(row) for row in rows),
        page=page,
        element_type="table",
        bbox=bbox,
        html=f"<table>{body}</table>",
    )
