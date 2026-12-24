import pytest
from pydantic import ValidationError

from rag_hive.chunkers import chunker_registry
from rag_hive.chunkers._words import SizedChunkerConfig, build_chunk, split_words, windows
from rag_hive.core.models import BoundingBox
from rag_hive.parsers import parser_registry
from rag_hive.retrievers import retriever_registry
from tests.documents import element

LEFT = BoundingBox(x0=0, y0=10, x1=50, y1=20)
RIGHT = BoundingBox(x0=40, y0=5, x1=90, y1=15)


@pytest.mark.parametrize(
    ("count", "expected"),
    [(0, []), (1, ["0"]), (4, ["0123"]), (5, ["0123", "34"]), (7, ["0123", "3456"])],
)
def test_windows_overlap_and_never_repeat_only_old_words(count: int, expected: list[str]) -> None:
    words = split_words([element(" ".join(str(number) for number in range(count)))])

    runs = ["".join(word.text for word in run) for run in windows(words, size=4, overlap=1)]

    assert runs == expected


def test_overlap_must_be_smaller_than_size() -> None:
    with pytest.raises(ValidationError, match="must be smaller"):
        SizedChunkerConfig(size=10, overlap=10)


def test_chunk_keeps_the_provenance_of_its_words() -> None:
    words = split_words(
        [
            element("A  title", kind="heading", bbox=LEFT),
            element("a | b | c", kind="table", bbox=RIGHT),
            element("end", page=2),
        ]
    )

    chunk = build_chunk("c1", words, "fake")

    assert chunk.text == "A  title\na | b | c\nend"
    assert (chunk.page, chunk.page_end, chunk.element_type) == (1, 2, "table")
    assert chunk.bbox == BoundingBox(x0=0, y0=5, x1=90, y1=20)
    assert chunk.parser == "fake"


def test_chunk_has_no_box_when_an_element_has_none() -> None:
    words = split_words([element("one", bbox=LEFT), element("two")])

    assert build_chunk("c1", words, "fake").bbox is None


def test_every_component_module_registers_under_its_own_name() -> None:
    for registry in (parser_registry, chunker_registry, retriever_registry):
        for name in registry.names():
            assert registry.get(name).name == name
