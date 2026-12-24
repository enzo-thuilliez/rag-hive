import asyncio
from pathlib import Path

import pytest
from pypdf.errors import PyPdfError

from rag_hive.core.models import DocumentElement
from rag_hive.parsers import parser_registry
from tests.documents import text_at, write_pdf


@pytest.fixture
def pdf(tmp_path: Path) -> Path:
    pages = [[text_at(20, 50, "First page")], [], [text_at(20, 50, "Third page")]]
    return write_pdf(tmp_path / "doc.pdf", pages)


def test_each_page_with_text_is_one_element(pdf: Path) -> None:
    parsed = asyncio.run(parser_registry.create("pypdf").parse(pdf))

    assert parsed.elements == [
        DocumentElement(text="First page", page=1, element_type="text"),
        DocumentElement(text="Third page", page=3, element_type="text"),
    ]
    assert (parsed.parser, parsed.source_path) == ("pypdf", pdf)
    assert parsed.metadata == {"page_count": 3}


def test_selected_pages_keep_their_number(pdf: Path) -> None:
    parsed = asyncio.run(parser_registry.create("pypdf").parse(pdf, [2, 3]))

    assert [element.page for element in parsed.elements] == [3]


def test_page_outside_the_file_is_rejected(pdf: Path) -> None:
    with pytest.raises(ValueError, match="page 4 is not in the file, which has 3"):
        asyncio.run(parser_registry.create("pypdf").parse(pdf, [1, 4]))


def test_file_that_is_not_a_pdf_is_rejected(tmp_path: Path) -> None:
    path = tmp_path / "fake.pdf"
    path.write_text("<html>Access denied</html>", encoding="utf-8")

    with pytest.raises(PyPdfError):
        asyncio.run(parser_registry.create("pypdf").parse(path))
