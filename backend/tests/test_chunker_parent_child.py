import asyncio

import pytest
from pydantic import ValidationError

from rag_hive.chunkers import chunker_registry
from tests.documents import document, element

OPTIONS = {"size": 2, "overlap": 1, "parent_size": 4}


def test_children_point_at_their_parent_and_stay_inside_it() -> None:
    source = document(element("a b c"), element("d e", page=2, kind="table"))

    chunks = asyncio.run(chunker_registry.create("parent-child", OPTIONS).chunk(source))

    assert [(chunk.id, chunk.parent_id, chunk.text) for chunk in chunks] == [
        ("p1-c1", "p1", "a b"),
        ("p1-c2", "p1", "b c"),
        ("p1-c3", "p1", "c\nd"),
        ("p2-c1", "p2", "e"),
    ]
    assert [chunk.metadata["parent_text"] for chunk in chunks] == ["a b c\nd"] * 3 + ["e"]
    assert (chunks[2].page, chunks[2].page_end) == (1, 2)
    assert chunks[3].element_type == "table"


def test_same_input_gives_the_same_chunks() -> None:
    source = document(element("a b c d e f g"))
    chunker = chunker_registry.create("parent-child", OPTIONS)

    assert asyncio.run(chunker.chunk(source)) == asyncio.run(chunker.chunk(source))
    assert asyncio.run(chunker.chunk(document())) == []


def test_parent_must_hold_a_child() -> None:
    with pytest.raises(ValidationError, match="must be at least size"):
        chunker_registry.create("parent-child", {"size": 10, "overlap": 0, "parent_size": 5})
