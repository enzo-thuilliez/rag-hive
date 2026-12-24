import asyncio

from rag_hive.chunkers import chunker_registry
from tests.documents import document, element


def test_one_chunk_per_page_with_text() -> None:
    source = document(
        element("a b"), element("c", kind="table"), element(" ", page=2), element("d", page=3)
    )
    chunker = chunker_registry.create("page")

    chunks = asyncio.run(chunker.chunk(source))

    assert [(chunk.id, chunk.text, chunk.page, chunk.last_page) for chunk in chunks] == [
        ("c1", "a b\nc", 1, 1),
        ("c2", "d", 3, 3),
    ]
    assert chunks == asyncio.run(chunker.chunk(source))
