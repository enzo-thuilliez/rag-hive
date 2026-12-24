import pytest

from rag_hive.core.models import Chunk
from rag_hive.retrievers import retriever_registry
from rag_hive.retrievers.dense import DenseRetriever

pytestmark = pytest.mark.anyio

VECTORS = [[0.0, 2.0], [3.0, 0.0], [1.0, 1.0], [0.0, 0.0]]


def chunks(count: int) -> list[Chunk]:
    return [
        Chunk(id=f"c{n}", text=f"text {n}", page=n, element_type="text", parser="fake")
        for n in range(1, count + 1)
    ]


async def filled() -> DenseRetriever:
    retriever = DenseRetriever()
    await retriever.index(chunks(4), VECTORS)
    return retriever


async def test_ranks_by_angle_not_length() -> None:
    hits = await (await filled()).search("q", 4, [5.0, 0.0])

    assert [hit.chunk.id for hit in hits] == ["c2", "c3", "c1", "c4"]
    assert [hit.score for hit in hits] == pytest.approx([1, 2**-0.5, 0, 0])


async def test_k_limits_the_results() -> None:
    retriever = await filled()

    assert len(await retriever.search("q", 2, [1.0, 0.0])) == 2
    assert len(await retriever.search("q", 99, [1.0, 0.0])) == 4
    assert await retriever.search("q", 0, [1.0, 0.0]) == []


async def test_an_empty_index_returns_nothing() -> None:
    assert await DenseRetriever().search("q", 5, [1.0]) == []


async def test_index_can_be_called_again() -> None:
    retriever = await filled()
    extra = chunks(5)[4:]
    await retriever.index(extra, [[1.0, 0.0]])

    hits = await retriever.search("q", 5, [1.0, 0.0])

    assert [hit.chunk.id for hit in hits][:2] == ["c2", "c5"]


async def test_missing_or_mismatched_vectors_are_rejected() -> None:
    retriever = DenseRetriever()

    with pytest.raises(ValueError, match="got no for 1"):
        await retriever.index(chunks(1))
    with pytest.raises(ValueError, match="got 4 for 2"):
        await retriever.index(chunks(2), VECTORS)
    with pytest.raises(ValueError, match="query's vector"):
        await retriever.search("q", 1)


async def test_is_registered_and_asks_for_embeddings() -> None:
    assert retriever_registry.get("dense").uses_embeddings
