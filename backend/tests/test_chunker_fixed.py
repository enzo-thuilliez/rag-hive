import asyncio

from rag_hive.chunkers import chunker_registry
from tests.documents import document, element


def test_windows_cross_elements_and_overlap() -> None:
    source = document(element("a b c"), element("d e", page=2, kind="table"), element("f", page=3))
    chunker = chunker_registry.create("fixed", {"size": 4, "overlap": 1})

    chunks = asyncio.run(chunker.chunk(source))

    assert [(chunk.id, chunk.text) for chunk in chunks] == [("c1", "a b c\nd"), ("c2", "d e\nf")]
    assert [(chunk.page, chunk.page_end, chunk.element_type) for chunk in chunks] == [
        (1, 2, "text"),
        (2, 3, "table"),
    ]
    assert all(chunk.parser == "fake" and chunk.parent_id is None for chunk in chunks)


def test_same_input_gives_the_same_chunks() -> None:
    source = document(element("one two three four five six seven"))
    chunker = chunker_registry.create("fixed", {"size": 3, "overlap": 1})

    assert asyncio.run(chunker.chunk(source)) == asyncio.run(chunker.chunk(source))


def test_empty_document_has_no_chunk() -> None:
    chunker = chunker_registry.create("fixed")

    assert asyncio.run(chunker.chunk(document())) == []
    assert asyncio.run(chunker.chunk(document(element("  ")))) == []
