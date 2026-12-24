import asyncio

from rag_hive.chunkers import chunker_registry
from rag_hive.core.models import Chunk, DocumentElement
from tests.documents import document, element


def split(*elements: DocumentElement, size: int = 50, overlap: int = 0) -> list[Chunk]:
    chunker = chunker_registry.create("markdown-header", {"size": size, "overlap": overlap})
    return asyncio.run(chunker.chunk(document(*elements)))


def heading(text: str, level: int | None = 1, page: int = 1) -> DocumentElement:
    return element(text, page=page, kind="heading", level=level)


def test_each_section_carries_its_heading_path() -> None:
    chunks = split(
        element("Preamble."),
        heading("Fees"),
        heading("Entry  fees", level=2),
        element("None.", page=2),
        heading("Exit fees", level=2, page=2),
        element("One percent.", page=3),
        heading("Risks", page=3),
        element("Some.", page=3),
    )

    assert [chunk.text for chunk in chunks] == [
        "Preamble.",
        "Fees > Entry fees\nNone.",
        "Fees > Exit fees\nOne percent.",
        "Risks\nSome.",
    ]
    assert chunks[0].metadata == {}
    assert chunks[1].metadata == {"heading_path": ["Fees", "Entry fees"]}
    assert [(chunk.id, chunk.page) for chunk in chunks] == [
        ("c1", 1),
        ("c2", 2),
        ("c3", 3),
        ("c4", 3),
    ]


def test_every_part_of_a_long_section_repeats_the_path() -> None:
    chunks = split(heading("Title"), element("a b c d e"), size=3, overlap=1)

    assert [chunk.text for chunk in chunks] == ["Title\na b c", "Title\nc d e"]


def test_heading_with_nothing_under_it_is_kept_once() -> None:
    chunks = split(heading("Empty"), heading("Parent"), heading("Child", level=2))

    assert [(chunk.text, chunk.element_type) for chunk in chunks] == [
        ("Empty", "heading"),
        ("Parent > Child", "heading"),
    ]


def test_heading_without_a_level_starts_a_top_section() -> None:
    chunks = split(
        heading("A"), heading("B", level=2), element("x"), heading("C", None), element("y")
    )

    assert [chunk.text for chunk in chunks] == ["A > B\nx", "C\ny"]


def test_without_headings_it_cuts_like_the_fixed_chunker() -> None:
    source = document(element("a b c"), element("d e", page=2))
    options = {"size": 3, "overlap": 1}

    by_header = asyncio.run(chunker_registry.create("markdown-header", options).chunk(source))

    assert [chunk.text for chunk in by_header] == ["a b c", "c\nd e"]
    assert split() == []
