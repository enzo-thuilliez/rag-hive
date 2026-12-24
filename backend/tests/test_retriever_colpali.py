import sys
from collections.abc import Iterator
from contextlib import nullcontext
from pathlib import Path
from types import SimpleNamespace

import pytest
from PIL import Image

from rag_hive.benchmark.grid import build_grid
from rag_hive.benchmark.pipeline import PipelineRunner
from rag_hive.core.models import Chunk
from rag_hive.evaluation.golden import ExpectedPassage, GoldenQuestion
from rag_hive.retrievers import retriever_registry
from rag_hive.retrievers.colpali import PageImageModelNotInstalledError, _load_model
from tests.documents import text_at, write_pdf

pytestmark = pytest.mark.anyio


type Numbers = list[float]


class FakeTensor(list[float]):
    """One number per page or query, where the model gives vectors."""

    def cpu(self) -> "FakeTensor":
        return self

    def float(self) -> "FakeTensor":
        return self

    def tolist(self) -> Numbers:
        return list(self)


class FakeInputs(dict[str, object]):
    def to(self, _device: str) -> "FakeInputs":
        return self


class FakeModels:
    """Stands in for transformers. A page's score is how dark its image is."""

    loaded: list[tuple[str, str]]
    batches: list[int]
    device = "cpu"

    @classmethod
    def from_pretrained(cls, name: str, device_map: str | None = None) -> "FakeModels":
        if device_map:
            cls.loaded.append((name, device_map))
        return cls()

    def eval(self) -> "FakeModels":
        return self

    def __call__(self, values: list[float]) -> SimpleNamespace:
        return SimpleNamespace(embeddings=FakeTensor(values))

    def process_images(self, images: list[Image.Image], *, return_tensors: str) -> FakeInputs:
        assert return_tensors == "pt"
        self.batches.append(len(images))
        light = [image.convert("L").resize((1, 1), Image.Resampling.BOX) for image in images]
        return FakeInputs(values=[255 - int(str(one.getpixel((0, 0)))) for one in light])

    def process_queries(self, text: list[str], *, return_tensors: str) -> FakeInputs:
        assert return_tensors == "pt"
        return FakeInputs(values=[1.0 for _ in text])

    def score_retrieval(self, _query: list[float], pages: list[float]) -> list[FakeTensor]:
        return [FakeTensor(pages)]


@pytest.fixture(autouse=True)
def models(monkeypatch: pytest.MonkeyPatch) -> Iterator[type[FakeModels]]:
    FakeModels.loaded, FakeModels.batches = [], []
    library = SimpleNamespace(AutoModelForPreTraining=FakeModels, AutoProcessor=FakeModels)
    monkeypatch.setitem(sys.modules, "transformers", library)
    monkeypatch.setitem(sys.modules, "torch", SimpleNamespace(inference_mode=nullcontext))
    _load_model.cache_clear()
    yield FakeModels
    _load_model.cache_clear()


def page_chunk(page: int, page_end: int | None = None) -> Chunk:
    return Chunk(
        id=f"c{page}", text="text", page=page, page_end=page_end, element_type="text", parser="fake"
    )


def ink(count: int) -> list[str]:
    """Drawing instructions for more or less text."""
    return [text_at(10, 30 + 20 * line, "MMMMMMMMMMMMMMMM") for line in range(count)]


async def test_a_pipeline_ranks_pages_by_their_image(
    tmp_path: Path, models: type[FakeModels]
) -> None:
    pdf = write_pdf(tmp_path / "doc.pdf", [ink(2), ink(9), ink(5)])
    question = GoldenQuestion(
        id="q",
        document_id="doc",
        question="Which page is the darkest?",
        answer="",
        type="factual",
        difficulty="easy",
        expected_passages=[ExpectedPassage(page=2, text="MMMM")],
    )
    (config,) = build_grid(["pypdf"], ["fixed"], retrievers=["colpali"])
    assert (config.chunker, config.embedder) == ("page", None)

    run = await PipelineRunner(pdf).run(config, [question], top_k=3, min_tokens=1)

    assert [hit.chunk.page for hit in run.retrievals[0].hits] == [2, 3, 1]
    assert models.batches == [2, 1]
    assert models.loaded == [("ModernVBERT/colmodernvbert-hf", "auto")]


async def test_index_needs_one_image_per_chunk() -> None:
    retriever = retriever_registry.create("colpali")

    assert await retriever.search("q", 5) == []
    with pytest.raises(ValueError, match="no image of page 1"):
        await retriever.index([page_chunk(1)])
    with pytest.raises(ValueError, match="needs the `page` chunker"):
        await retriever.index([page_chunk(1, 2)])


def test_other_retrievers_refuse_images() -> None:
    with pytest.raises(TypeError, match="bm25 retriever does not use page images"):
        retriever_registry.create("bm25").set_page_images({})


def test_the_grid_pairs_it_once_per_parser() -> None:
    grid = build_grid(["pypdf"], ["fixed", "recursive"], retrievers=["bm25", "colpali"])

    assert [config.components for config in grid] == [
        ["pypdf", "fixed", "bm25"],
        ["pypdf", "recursive", "bm25"],
        ["pypdf", "page", "colpali"],
    ]


async def test_missing_library_says_what_to_install(
    monkeypatch: pytest.MonkeyPatch, tmp_path: Path
) -> None:
    monkeypatch.setitem(sys.modules, "transformers", None)
    pdf = write_pdf(tmp_path / "doc.pdf", [ink(1)])
    (config,) = build_grid(["pypdf"], retrievers=["colpali"])

    with pytest.raises(PageImageModelNotInstalledError, match="uv sync --extra embeddings"):
        await PipelineRunner(pdf).run(config, [], top_k=1, min_tokens=1)
