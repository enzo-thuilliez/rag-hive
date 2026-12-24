import pytest

from rag_hive.core.models import Chunk
from rag_hive.retrievers import retriever_registry
from rag_hive.retrievers.hybrid import HybridConfig, HybridRetriever

pytestmark = pytest.mark.anyio

TEXTS = ["the annual fee", "a yearly charge", "the fund fee", "nothing alike"]
VECTORS = [[0.8, 0.6], [1.0, 0.0], [0.0, 1.0], [-1.0, 0.0]]
QUERY = [1.0, 0.0]


async def filled(config: HybridConfig | None = None) -> HybridRetriever:
    retriever = HybridRetriever(config)
    chunks = [
        Chunk(id=f"c{n}", text=text, page=1, element_type="text", parser="fake")
        for n, text in enumerate(TEXTS, start=1)
    ]
    await retriever.index(chunks, VECTORS)
    return retriever


async def test_a_chunk_both_rankings_like_comes_first() -> None:
    # Dense: c2, c1, c3, c4. BM25 for "annual fee": c1, c3; the others share no word.
    hits = await (await filled()).search("annual fee", 4, QUERY)

    assert [hit.chunk.id for hit in hits] == ["c1", "c3", "c2", "c4"]
    assert [hit.score for hit in hits] == pytest.approx(
        [1 / 62 + 1 / 61, 1 / 63 + 1 / 62, 1 / 61, 1 / 64]
    )


async def test_without_a_shared_word_the_dense_order_stays() -> None:
    hits = await (await filled()).search("cost", 4, QUERY)

    assert [hit.chunk.id for hit in hits] == ["c2", "c1", "c3", "c4"]


async def test_rrf_k_sets_the_weight_of_the_first_ranks() -> None:
    hits = await (await filled(HybridConfig(rrf_k=0))).search("annual fee", 4, QUERY)

    assert [hit.score for hit in hits] == pytest.approx([1.5, 1, 1 / 3 + 1 / 2, 1 / 4])
    assert [hit.chunk.id for hit in hits] == ["c1", "c2", "c3", "c4"]


async def test_k_limits_the_results() -> None:
    retriever = await filled()

    assert len(await retriever.search("fee", 1, QUERY)) == 1
    assert len(await retriever.search("fee", 99, QUERY)) == 4
    assert await HybridRetriever().search("fee", 5, QUERY) == []


async def test_missing_vectors_are_rejected() -> None:
    retriever = await filled()

    with pytest.raises(ValueError, match="query's vector"):
        await retriever.search("fee", 1)
    with pytest.raises(ValueError, match="one vector per chunk"):
        await retriever.index([Chunk(id="x", text="x", page=1, element_type="text", parser="f")])


async def test_is_registered_and_asks_for_embeddings() -> None:
    assert retriever_registry.get("hybrid").uses_embeddings
