import sys
from collections.abc import Iterator
from pathlib import Path
from types import SimpleNamespace

import pytest

from rag_hive.core.models import BoundingBox
from rag_hive.parsers import parser_registry
from rag_hive.parsers.docling import (
    DoclingConversionError,
    DoclingNotInstalledError,
    _load_converter,
)
from tests.documents import text_at, write_pdf

pytestmark = pytest.mark.anyio


class FakeBox:
    """Docling's boxes start from the bottom of the page."""

    def __init__(self, left: float, top: float, right: float, bottom: float) -> None:
        self.l, self.t, self.r, self.b = left, top, right, bottom

    def to_top_left_origin(self, page_height: float) -> "FakeBox":
        return FakeBox(self.l, page_height - self.t, self.r, page_height - self.b)


def item(label: str, text: str | None = None, page: int = 1, **fields: object) -> SimpleNamespace:
    where = SimpleNamespace(page_no=page, bbox=FakeBox(10, 380, 90, 360))
    if text is not None:
        fields["text"] = text
    return SimpleNamespace(label=label, prov=[where], **fields)


def table(*rows: tuple[str, ...]) -> SimpleNamespace:
    grid = [[SimpleNamespace(text=cell) for cell in row] for row in rows]
    return item(
        "table",
        data=SimpleNamespace(grid=grid),
        export_to_html=lambda _document: "<table>...</table>",
    )


class FakeConverter:
    """Stands in for `DocumentConverter`."""

    created: list[SimpleNamespace]
    ranges: list[tuple[int, int]]
    items: list[SimpleNamespace]
    status: str

    def __init__(self, format_options: dict[str, SimpleNamespace]) -> None:
        self.created.append(format_options["pdf"].pipeline_options)

    def convert(self, _source: Path, *, page_range: tuple[int, int]) -> SimpleNamespace:
        self.ranges.append(page_range)
        items = [one for one in self.items if page_range[0] <= one.prov[0].page_no <= page_range[1]]
        document = SimpleNamespace(
            pages={number: SimpleNamespace(size=SimpleNamespace(height=400)) for number in (1, 2)},
            iterate_items=lambda: [(one, 1) for one in items],
        )
        errors = [SimpleNamespace(error_message="page 2 is broken")]
        return SimpleNamespace(status=self.status, errors=errors, document=document)


@pytest.fixture(autouse=True)
def docling(monkeypatch: pytest.MonkeyPatch) -> Iterator[type[FakeConverter]]:
    FakeConverter.created, FakeConverter.ranges, FakeConverter.items = [], [], []
    FakeConverter.status = "success"
    modules = {
        "docling": SimpleNamespace(),
        "docling.datamodel": SimpleNamespace(),
        "docling.document_converter": SimpleNamespace(
            DocumentConverter=FakeConverter, PdfFormatOption=SimpleNamespace
        ),
        "docling.datamodel.base_models": SimpleNamespace(InputFormat=SimpleNamespace(PDF="pdf")),
        "docling.datamodel.pipeline_options": SimpleNamespace(PdfPipelineOptions=SimpleNamespace),
    }
    for name, module in modules.items():
        monkeypatch.setitem(sys.modules, name, module)
    _load_converter.cache_clear()
    yield FakeConverter
    _load_converter.cache_clear()


@pytest.fixture
def pdf(tmp_path: Path) -> Path:
    return write_pdf(tmp_path / "doc.pdf", [[text_at(10, 50, "a")]] * 5)


async def test_items_become_elements_with_their_place(
    pdf: Path, docling: type[FakeConverter]
) -> None:
    docling.items = [
        item("title", "Rulebook"),
        item("section_header", "Fees", level=1),
        item("text", "The fee is low."),
        item("list_item", "Entry fee", page=2),
        item("picture"),
    ]

    document = await parser_registry.create("docling").parse(pdf)

    assert [(e.text, e.page, e.element_type, e.level) for e in document.elements] == [
        ("Rulebook", 1, "heading", 1),
        ("Fees", 1, "heading", 2),
        ("The fee is low.", 1, "text", None),
        ("Entry fee", 2, "list", None),
    ]
    assert document.elements[0].bbox == BoundingBox(x0=10, y0=20, x1=90, y1=40)
    assert (document.parser, document.metadata) == ("docling", {"page_count": 5})


async def test_tables_keep_their_rows(pdf: Path, docling: type[FakeConverter]) -> None:
    docling.items = [table(("Fee", "Rate"), ("Entry\nfee", "2%"))]

    (element,) = (await parser_registry.create("docling").parse(pdf)).elements

    assert element.element_type == "table"
    assert element.text == "Fee | Rate\nEntry fee | 2%"
    assert element.html == "<table>...</table>"


async def test_only_the_selected_pages_are_converted(
    pdf: Path, docling: type[FakeConverter]
) -> None:
    await parser_registry.create("docling").parse(pdf)
    await parser_registry.create("docling").parse(pdf, [1, 2, 4])

    assert docling.ranges == [(1, 5), (1, 2), (4, 4)]
    with pytest.raises(ValueError, match="page 6"):
        await parser_registry.create("docling").parse(pdf, [6])


async def test_models_load_once_per_options(pdf: Path, docling: type[FakeConverter]) -> None:
    for options in ({}, {}, {"table_structure": False}):
        await parser_registry.create("docling", options).parse(pdf)

    assert [(one.do_ocr, one.do_table_structure) for one in docling.created] == [
        (False, True),
        (False, False),
    ]


async def test_missing_pages_are_an_error(pdf: Path, docling: type[FakeConverter]) -> None:
    docling.status = "partial_success"

    with pytest.raises(DoclingConversionError, match="pages 1-5: page 2 is broken"):
        await parser_registry.create("docling").parse(pdf)


async def test_missing_library_says_what_to_install(
    pdf: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.setitem(sys.modules, "docling.document_converter", None)

    with pytest.raises(DoclingNotInstalledError, match="uv sync --extra docling"):
        await parser_registry.create("docling").parse(pdf)
