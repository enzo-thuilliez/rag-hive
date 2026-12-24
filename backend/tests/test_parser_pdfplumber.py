import asyncio
from pathlib import Path

import pytest

from rag_hive.core.models import BoundingBox
from rag_hive.parsers import parser_registry
from tests.documents import line, text_at, write_pdf

GRID = [line(20, y, 220, y) for y in (100, 130, 160)] + [
    line(x, 100, x, 160) for x in (20, 120, 220)
]


@pytest.fixture
def pdf(tmp_path: Path) -> Path:
    first = [
        text_at(20, 40, "A paragraph on"),
        text_at(20, 54, "two lines."),
        text_at(20, 85, "Another one."),
        *GRID,
        text_at(25, 120, "Fund"),
        text_at(125, 120, "Fee"),
        text_at(25, 150, "A & B"),
        text_at(125, 150, "0.2%"),
        text_at(20, 200, "After the table."),
    ]
    return write_pdf(tmp_path / "doc.pdf", [first, [text_at(20, 40, "Next page")]])


def test_text_and_tables_come_out_in_reading_order(pdf: Path) -> None:
    parsed = asyncio.run(parser_registry.create("pdfplumber").parse(pdf))

    assert [(item.page, item.element_type, item.text) for item in parsed.elements] == [
        (1, "text", "A paragraph on\ntwo lines."),
        (1, "text", "Another one."),
        (1, "table", "Fund | Fee\nA & B | 0.2%"),
        (1, "text", "After the table."),
        (2, "text", "Next page"),
    ]
    assert parsed.parser == "pdfplumber"
    assert parsed.metadata == {"page_count": 2}


def test_table_keeps_its_structure_and_position(pdf: Path) -> None:
    parsed = asyncio.run(parser_registry.create("pdfplumber").parse(pdf, [1]))

    table = next(item for item in parsed.elements if item.element_type == "table")
    assert table.html == (
        "<table><tr><td>Fund</td><td>Fee</td></tr><tr><td>A &amp; B</td><td>0.2%</td></tr></table>"
    )
    assert table.bbox == BoundingBox(x0=20, y0=100, x1=220, y1=160)


def test_text_block_has_a_box_from_the_top_left(pdf: Path) -> None:
    parsed = asyncio.run(parser_registry.create("pdfplumber").parse(pdf, [1]))

    box = parsed.elements[0].bbox
    assert box is not None
    assert box.x0 == pytest.approx(20, abs=1)
    assert 25 < box.y0 < 40
    assert 54 < box.y1 < 60


def test_a_simple_frame_is_text(tmp_path: Path) -> None:
    frame = [line(20, 100, 220, 100), line(20, 130, 220, 130)]
    frame += [line(20, 100, 20, 130), line(220, 100, 220, 130)]
    path = write_pdf(tmp_path / "frame.pdf", [[*frame, text_at(25, 120, "Note")]])

    parsed = asyncio.run(parser_registry.create("pdfplumber").parse(path))

    assert [(item.element_type, item.text) for item in parsed.elements] == [("text", "Note")]


def test_a_frame_around_the_page_does_not_hide_the_table_in_it(tmp_path: Path) -> None:
    # Two rows and two columns, but text in only one cell: how slides are often drawn.
    frame = [line(5, y, 295, y) for y in (5, 380, 395)] + [
        line(x, 5, x, 395) for x in (5, 280, 295)
    ]
    cells = [text_at(25, 120, "a"), text_at(125, 120, "b"), text_at(25, 150, "c")]
    path = write_pdf(
        tmp_path / "slide.pdf",
        [[*frame, *GRID, *cells, text_at(125, 150, "d"), text_at(20, 40, "Title")]],
    )

    parsed = asyncio.run(parser_registry.create("pdfplumber").parse(path))

    assert [(item.element_type, item.text) for item in parsed.elements] == [
        ("text", "Title"),
        ("table", "a | b\nc | d"),
    ]


def test_page_outside_the_file_is_rejected(pdf: Path) -> None:
    with pytest.raises(ValueError, match="page 3 is not in the file"):
        asyncio.run(parser_registry.create("pdfplumber").parse(pdf, [3]))
