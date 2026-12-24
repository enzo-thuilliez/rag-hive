import asyncio
from collections.abc import Sequence
from unittest.mock import patch

import pytest

from rag_hive.chunkers import chunker_registry
from rag_hive.core.models import Chunk, ParsedDocument
from rag_hive.embedders import Embedder, embedder_registry
from tests.documents import document, element

TOPICS = ("bee", "tax", "sea")


class TopicEmbedder(Embedder):
    """One dimension per topic word."""

    name = "topics"

    @property
    def dimension(self) -> int:
        return len(TOPICS)

    async def embed_documents(self, texts: Sequence[str]) -> list[list[float]]:
        return [[float(text.lower().count(topic)) for topic in TOPICS] for text in texts]

    async def embed_query(self, text: str) -> list[float]:
        return (await self.embed_documents([text]))[0]


def chunk(source: ParsedDocument, **options: float) -> list[Chunk]:
    config = {"overlap": 0, "min_size": 1, "cut_share": 0.4, "embedder": "topics", **options}
    with patch.object(embedder_registry, "_classes", {"topics": TopicEmbedder}):
        chunker = chunker_registry.create("semantic", config)
        return asyncio.run(chunker.chunk(source))


def texts(*elements: str, **options: float) -> list[str]:
    return [item.text for item in chunk(document(*map(element, elements)), **options)]


STORY = "Bee one. Bee two. Tax one. Tax two. Sea one. Sea two."


def test_cuts_where_the_topic_changes() -> None:
    assert texts(STORY) == ["Bee one. Bee two.", "Tax one. Tax two.", "Sea one. Sea two."]


def test_sentences_of_one_topic_stay_together_across_elements() -> None:
    assert texts("Bee one.", "Bee two. Tax one.", "Tax two.", cut_share=0.34) == [
        "Bee one.\nBee two.",
        "Tax one.\nTax two.",
    ]


@pytest.mark.parametrize(
    ("options", "expected"),
    [
        ({"cut_share": 0}, [STORY]),
        ({"min_size": 5}, ["Bee one. Bee two. Tax one. Tax two.", "Sea one. Sea two."]),
        (
            {"cut_share": 0, "size": 4, "overlap": 2},
            [
                "Bee one. Bee two.",
                "Bee two. Tax one.",
                "Tax one. Tax two.",
                "Tax two. Sea one.",
                "Sea one. Sea two.",
            ],
        ),
    ],
)
def test_options_bound_the_chunks(options: dict[str, float], expected: list[str]) -> None:
    assert texts(STORY, **options) == expected


def test_nothing_to_compare() -> None:
    assert texts() == []
    assert texts("Bee") == ["Bee"]


def test_provenance_follows_the_elements() -> None:
    source = document(element("Bee one. Tax one."), element("Tax two.", page=2, kind="list"))

    chunks = chunk(source, window=1, cut_share=0.5)

    assert [(item.id, item.page, item.last_page, item.element_type) for item in chunks] == [
        ("c1", 1, 1, "text"),
        ("c2", 1, 2, "text"),
    ]
    assert chunks == chunk(source, window=1, cut_share=0.5)
