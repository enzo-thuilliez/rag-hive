import sys
from collections.abc import Iterator
from pathlib import Path
from types import SimpleNamespace

import pytest

from rag_hive.benchmark.grid import build_grid
from rag_hive.benchmark.models import PipelineConfig
from rag_hive.benchmark.pipeline import PipelineRunner
from rag_hive.core.models import Chunk, ScoredChunk
from rag_hive.evaluation.golden import ExpectedPassage, GoldenQuestion
from rag_hive.rerankers import reranker_registry
from rag_hive.rerankers.cross_encoder import RerankerNotInstalledError, _load_model
from tests.documents import text_at, write_pdf

pytestmark = pytest.mark.anyio


class FakeScores(list[float]):
    def tolist(self) -> list[float]:
        return list(self)


class FakeCrossEncoder:
    """Stands in for `CrossEncoder`: a text's score is how many times it says "gold"."""

    loaded: list[tuple[str, str | None]]
    pairs: list[tuple[str, str]]

    def __init__(self, model: str, *, device: str | None = None) -> None:
        self.loaded.append((model, device))

    def predict(self, inputs: list[tuple[str, str]], **_options: object) -> FakeScores:
        self.pairs.extend(inputs)
        return FakeScores(float(text.count("gold")) for _, text in inputs)


@pytest.fixture(autouse=True)
def model(monkeypatch: pytest.MonkeyPatch) -> Iterator[type[FakeCrossEncoder]]:
    FakeCrossEncoder.loaded, FakeCrossEncoder.pairs = [], []
    library = SimpleNamespace(CrossEncoder=FakeCrossEncoder)
    monkeypatch.setitem(sys.modules, "sentence_transformers", library)
    _load_model.cache_clear()
    yield FakeCrossEncoder
    _load_model.cache_clear()


def hits(*texts: str) -> list[ScoredChunk]:
    return [
        ScoredChunk(
            chunk=Chunk(id=text, text=text, page=1, element_type="text", parser="fake"), score=9
        )
        for text in texts
    ]


async def test_sorts_by_the_model_and_keeps_ties_in_order(model: type[FakeCrossEncoder]) -> None:
    reranker = reranker_registry.create("cross-encoder")

    ranked = await reranker.rerank("metal?", hits("tin", "gold", "zinc", "gold gold"))

    assert [(hit.chunk.id, hit.score) for hit in ranked] == [
        ("gold gold", 2),
        ("gold", 1),
        ("tin", 0),
        ("zinc", 0),
    ]
    assert model.pairs[0] == ("metal?", "tin")


async def test_model_comes_from_the_settings_and_loads_once(model: type[FakeCrossEncoder]) -> None:
    assert await reranker_registry.create("cross-encoder").rerank("q", []) == []
    assert model.loaded == []

    await reranker_registry.create("cross-encoder").rerank("q", hits("a"))
    await reranker_registry.create("cross-encoder", {"batch_size": 2}).rerank("q", hits("a"))
    assert model.loaded == [("BAAI/bge-reranker-v2-m3", None)]


async def test_missing_library_says_what_to_install(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setitem(sys.modules, "sentence_transformers", None)

    with pytest.raises(RerankerNotInstalledError, match="uv sync --extra embeddings"):
        await reranker_registry.create("cross-encoder").rerank("q", hits("a"))


def test_the_grid_only_has_rerankers_when_asked() -> None:
    assert {config.reranker for config in build_grid()} == {None}

    grid = build_grid(["pypdf"], ["fixed"], None, ["bm25"], [None, "cross-encoder"])

    assert [config.components for config in grid] == [
        ["pypdf", "fixed", "bm25"],
        ["pypdf", "fixed", "bm25", "cross-encoder"],
    ]


async def test_a_pipeline_reranks_only_its_first_candidates(
    tmp_path: Path, model: type[FakeCrossEncoder]
) -> None:
    # One chunk each. BM25 returns them in this order: the first says "metal" most often.
    lines = [
        "metal metal metal metal zinc",
        "metal metal metal zinc gold",
        "metal metal gold gold zinc",
        "metal gold gold gold gold",
    ]
    pdf = write_pdf(tmp_path / "doc.pdf", [[text_at(10, 50, line)] for line in lines])
    question = GoldenQuestion(
        id="q",
        document_id="doc",
        question="metal",
        answer="",
        type="factual",
        difficulty="easy",
        expected_passages=[ExpectedPassage(page=1, text="metal")],
    )
    config = PipelineConfig(
        id="c",
        parser="pypdf",
        chunker="fixed",
        chunker_options={"size": 5, "overlap": 0},
        retriever="bm25",
        reranker="cross-encoder",
        rerank_candidates=3,
    )

    run = await PipelineRunner(pdf).run(config, [question], top_k=1, min_tokens=20)

    assert [hit.chunk.page for hit in run.retrievals[0].hits] == [3, 2, 1, 4]
    assert len(model.pairs) == 3
