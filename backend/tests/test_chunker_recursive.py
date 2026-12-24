import asyncio

import pytest

from rag_hive.chunkers import chunker_registry
from tests.documents import document, element


def texts(*elements: str, size: int, overlap: int = 0) -> list[str]:
    chunker = chunker_registry.create("recursive", {"size": size, "overlap": overlap})
    source = document(*(element(text) for text in elements))
    return [chunk.text for chunk in asyncio.run(chunker.chunk(source))]


@pytest.mark.parametrize(
    ("elements", "size", "expected"),
    [
        (["a b", "c d", "e f"], 5, ["a b\nc d", "e f"]),
        (["a b\n\nc d e"], 4, ["a b", "c d e"]),
        (["One two. Three four. Five"], 4, ["One two. Three four.", "Five"]),
        (
            ["He paid 3.5 euros e.g. for tea. Then left"],
            8,
            ["He paid 3.5 euros e.g. for tea.", "Then left"],
        ),
        (["a b c d e"], 2, ["a b", "c d", "e"]),
        (["a b c"], 3, ["a b c"]),
        ([], 3, []),
    ],
)
def test_cuts_at_the_best_boundary(elements: list[str], size: int, expected: list[str]) -> None:
    assert texts(*elements, size=size) == expected


def test_overlap_counts_towards_the_size() -> None:
    chunks = texts("a b c d e f g h", size=4, overlap=2)

    assert chunks == ["a b c d", "c d e f", "e f g h"]


def test_provenance_follows_the_elements() -> None:
    source = document(element("a b"), element("c d", page=2, kind="list"))
    chunker = chunker_registry.create("recursive", {"size": 3, "overlap": 0})

    chunks = asyncio.run(chunker.chunk(source))

    assert [(chunk.page, chunk.last_page, chunk.element_type) for chunk in chunks] == [
        (1, 1, "text"),
        (2, 2, "list"),
    ]
    assert chunks == asyncio.run(chunker.chunk(source))
