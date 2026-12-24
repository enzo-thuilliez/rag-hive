import asyncio

import pytest

from rag_hive.core.models import Chunk
from rag_hive.retrievers import Retriever, retriever_registry


def chunk(chunk_id: str, text: str) -> Chunk:
    return Chunk(id=chunk_id, text=text, page=1, element_type="text", parser="fake")


CHUNKS = [
    chunk("weather", "the weather is fine today"),
    chunk("both", "the management fee of the fund"),
    chunk("one", "the fund is domiciled in France"),
    chunk("number", "a fee of 1,234.5 euros"),
]


@pytest.fixture
def retriever() -> Retriever:
    bm25 = retriever_registry.create("bm25")
    asyncio.run(bm25.index(CHUNKS))
    return bm25


def ids(retriever: Retriever, query: str, k: int) -> list[str]:
    return [hit.chunk.id for hit in asyncio.run(retriever.search(query, k))]


def test_chunks_sharing_more_rare_words_come_first(retriever: Retriever) -> None:
    assert ids(retriever, "Management FEE fund", 2) == ["both", "number"]


def test_scores_match_the_formula() -> None:
    retriever = retriever_registry.create("bm25", {"k1": 1, "b": 0})
    asyncio.run(retriever.index([chunk("a", "fee fee"), chunk("b", "other")]))

    hits = asyncio.run(retriever.search("fee", 2))

    # idf = ln(1 + 1.5 / 1.5) = ln 2, term weight = 2 * 2 / (2 + 1)
    assert [hit.score for hit in hits] == [pytest.approx(0.6931 * 4 / 3, abs=1e-3), 0]


def test_large_k_returns_every_chunk_and_ties_keep_their_order(retriever: Retriever) -> None:
    assert ids(retriever, "nothing matches this", 50) == ["weather", "both", "one", "number"]


def test_numbers_are_matched_whole(retriever: Retriever) -> None:
    assert ids(retriever, "1,234.5", 1) == ["number"]
    assert asyncio.run(retriever.search("234", 1))[0].score == 0


def test_empty_index_returns_nothing() -> None:
    assert ids(retriever_registry.create("bm25"), "fee", 5) == []


def test_indexing_twice_adds_to_the_index(retriever: Retriever) -> None:
    asyncio.run(retriever.index([chunk("late", "zebra")]))

    assert ids(retriever, "zebra", 1) == ["late"]
    assert len(ids(retriever, "zebra", 50)) == 5
