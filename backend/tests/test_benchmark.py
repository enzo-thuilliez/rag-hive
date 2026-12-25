"""The benchmark on a tiny generated PDF and golden set, with the real components."""

import asyncio
import json
from collections.abc import Iterator
from pathlib import Path

import pytest
import yaml

from rag_hive.benchmark.__main__ import main
from rag_hive.benchmark.grid import build_grid
from rag_hive.benchmark.models import PipelineConfig
from rag_hive.benchmark.overall import OverallReport
from rag_hive.benchmark.pipeline import PipelineRunner
from rag_hive.benchmark.report import BenchmarkReport
from rag_hive.benchmark.runner import run_grid
from rag_hive.chunkers import chunker_registry
from rag_hive.config import get_settings
from rag_hive.core.models import Chunk, ParsedDocument
from rag_hive.embedders import Embedder, embedder_registry
from rag_hive.evaluation.golden import ExpectedPassage, GoldenQuestion
from rag_hive.evaluation.scoring import extracted_share, score_questions
from rag_hive.parsers import parser_registry
from rag_hive.parsers.pypdf import PypdfParser
from rag_hive.retrievers import retriever_registry
from tests.documents import text_at, write_pdf

pytestmark = pytest.mark.anyio

DOCUMENT = "ecb-economic-bulletin-2026-06"
FEE = "The annual management fee is 0.35 percent"
RISK = "Investors may lose all of their capital"


@pytest.fixture
def pdf(tmp_path: Path) -> Path:
    pages = [[text_at(20, 40, FEE)], [text_at(20, 40, RISK)], [text_at(20, 40, "Contact us")]]
    return write_pdf(tmp_path / f"{DOCUMENT}.pdf", pages)


def question(slug: str, text: str, page: int, passage: str) -> GoldenQuestion:
    return GoldenQuestion(
        id=slug,
        document_id=DOCUMENT,
        question=text,
        answer="See the passage.",
        type="factual",
        difficulty="easy",
        expected_passages=[ExpectedPassage(page=page, text=passage)],
    )


NEED_A_MODEL = {"agentic", "colpali", "docling", "semantic"}
"""Components tested with a fake model in their own file."""

QUESTIONS = [
    question("fee", "What is the annual management fee?", 1, FEE),
    question("risk", "Can investors lose their capital?", 2, RISK),
    GoldenQuestion(
        id="ceo",
        document_id=DOCUMENT,
        question="Who is the chief executive?",
        answer="The document does not say.",
        type="unanswerable",
        difficulty="easy",
    ),
]


class WordEmbedder(Embedder):
    """Counts the letters of the text. Records its calls."""

    name = "letters"
    calls: list[int]
    dimension = 26

    async def embed_documents(self, texts: list[str]) -> list[list[float]]:  # type: ignore[override]
        self.calls.append(len(texts))
        return [await self.embed_query(text) for text in texts]

    async def embed_query(self, text: str) -> list[float]:
        return [float(text.lower().count(chr(97 + n))) for n in range(26)]


@pytest.fixture
def letters(monkeypatch: pytest.MonkeyPatch) -> type[WordEmbedder]:
    WordEmbedder.calls = []
    get = embedder_registry.get
    monkeypatch.setattr(
        embedder_registry, "get", lambda name: WordEmbedder if name == "letters" else get(name)
    )
    return WordEmbedder


def test_grid_pairs_embedders_only_with_retrievers_that_use_them() -> None:
    grid = build_grid(["pypdf"], ["fixed", "recursive"], retrievers=["bm25", "dense"])

    assert [(c.id, c.chunker, c.embedder, c.retriever) for c in grid] == [
        ("cfg-1", "fixed", None, "bm25"),
        ("cfg-2", "fixed", "sentence-transformers", "dense"),
        ("cfg-3", "recursive", None, "bm25"),
        ("cfg-4", "recursive", "sentence-transformers", "dense"),
    ]


def test_grid_rejects_unknown_names() -> None:
    with pytest.raises(LookupError, match="unknown chunker 'nope'"):
        build_grid(chunkers=["nope"])


@pytest.mark.usefixtures("letters")
async def test_every_local_pipeline_runs_end_to_end(pdf: Path, tmp_path: Path) -> None:
    parsers = [name for name in parser_registry.names() if name not in NEED_A_MODEL]
    chunkers = [name for name in chunker_registry.names() if name not in NEED_A_MODEL]
    retrievers = [name for name in retriever_registry.names() if name not in NEED_A_MODEL]
    grid = build_grid(parsers, chunkers, ["letters"], retrievers)

    results = await run_grid(
        PipelineRunner(pdf), grid, QUESTIONS, ks=[1, 3], token_budgets=[100], raw_dir=tmp_path
    )

    assert [result.error for result in results] == [None] * len(grid)
    bm25 = next(result for result in results if result.config.retriever == "bm25")
    assert bm25.scores is not None
    assert bm25.scores.question_count == 2
    assert bm25.scores.recall_at_tokens == {100: 1}
    assert bm25.extracted_share == 1
    raw = json.loads((tmp_path / f"{bm25.config.id}.json").read_text())
    assert [item["question_id"] for item in raw["retrievals"]] == ["fee", "risk", "ceo"]


async def test_configs_share_their_stages(
    pdf: Path, letters: type[WordEmbedder], monkeypatch: pytest.MonkeyPatch
) -> None:
    parsed: list[Path] = []
    parse = PypdfParser.parse

    async def counting(self: PypdfParser, path: Path, pages: None = None) -> ParsedDocument:
        parsed.append(path)
        return await parse(self, path, pages)

    monkeypatch.setattr(PypdfParser, "parse", counting)
    runner = PipelineRunner(pdf)
    grid = build_grid(["pypdf"], ["fixed"], ["letters"], ["bm25", "dense", "hybrid"])

    runs = [runner.run(config, QUESTIONS, top_k=1, min_tokens=1) for config in grid]
    await asyncio.gather(*runs)

    assert len(parsed) == 1
    assert letters.calls == [1]


async def test_a_failing_config_does_not_stop_the_others(pdf: Path, tmp_path: Path) -> None:
    good = PipelineConfig(id="good", parser="pypdf", chunker="fixed", retriever="bm25")
    grid = [
        good.model_copy(update={"id": "bad-option", "chunker_options": {"size": 0}}),
        good.model_copy(update={"id": "no-embedder", "retriever": "dense"}),
        good,
    ]

    results = await run_grid(
        PipelineRunner(pdf), grid, QUESTIONS, ks=[1], token_budgets=[50], raw_dir=tmp_path
    )

    assert "size" in (results[0].error or "")
    assert "needs an embedder" in (results[1].error or "")
    assert results[2].error is None
    assert (tmp_path / "good.json").is_file()
    assert not (tmp_path / "no-embedder.json").is_file()


async def test_retrieves_until_the_token_budget_is_full(pdf: Path) -> None:
    config = PipelineConfig(
        id="small",
        parser="pypdf",
        chunker="fixed",
        chunker_options={"size": 2, "overlap": 0},
        retriever="bm25",
    )

    small = await PipelineRunner(pdf).run(config, QUESTIONS[:1], top_k=1, min_tokens=5)
    everything = await PipelineRunner(pdf).run(config, QUESTIONS[:1], top_k=1, min_tokens=999)

    assert len(small.retrievals[0].hits) == 4
    assert len(everything.retrievals[0].hits) == everything.chunk_count


async def test_only_the_selected_pages_are_read(pdf: Path) -> None:
    config = PipelineConfig(id="c", parser="pypdf", chunker="fixed", retriever="bm25")
    document = await PipelineRunner(pdf, [2]).parsed(config)

    assert {element.page for element in document.elements} == {2}
    assert extracted_share(document, QUESTIONS) == 0.5
    assert extracted_share(document, QUESTIONS[2:]) is None


def test_a_question_without_results_scores_zero() -> None:
    chunk = Chunk(id="c", text=FEE, page=1, element_type="text", parser="fake")

    scores = score_questions(QUESTIONS, {"fee": [chunk]}, [1], [10])

    assert scores is not None
    assert scores.recall_at_k == {1: 0.5}
    assert score_questions(QUESTIONS[2:], {}, [1], [10]) is None


@pytest.fixture
def folders(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> Path:
    monkeypatch.setenv("CORPUS_RAW_DIR", str(tmp_path))
    monkeypatch.setenv("GOLDEN_DIR", str(tmp_path))
    monkeypatch.setenv("BENCHMARK_DIR", str(tmp_path / "out"))
    get_settings.cache_clear()
    golden = [item.model_dump(mode="json") for item in QUESTIONS]
    (tmp_path / f"{DOCUMENT}.yaml").write_text(yaml.safe_dump(golden), encoding="utf-8")
    return tmp_path


@pytest.fixture(autouse=True)
def _fresh_settings() -> Iterator[None]:
    get_settings.cache_clear()
    yield
    get_settings.cache_clear()


@pytest.mark.usefixtures("pdf")
def test_command_runs_a_subset(folders: Path) -> None:
    code = main([DOCUMENT, "--parser", "pypdf", "--chunker", "fixed", "--retriever", "bm25"])

    assert code == 0
    assert len(list(folders.glob("out/*/*/raw/cfg-1.json"))) == 1
    (results,) = folders.glob("out/*/*/results.json")
    report = BenchmarkReport.model_validate_json(results.read_text(encoding="utf-8"))
    assert report.question_count == 2
    assert "| 1 | pypdf | fixed |" in (results.parent / "report.md").read_text(encoding="utf-8")


def test_command_ranks_over_several_documents(
    folders: Path, pdf: Path, caplog: pytest.LogCaptureFixture
) -> None:
    other = "nvidia-q3-fy2026-presentation"
    arguments = [DOCUMENT, other, DOCUMENT, "--parser", "pypdf", "--retriever", "bm25"]
    golden = (folders / f"{DOCUMENT}.yaml").read_text(encoding="utf-8")
    (folders / f"{other}.yaml").write_text(golden.replace(DOCUMENT, other), encoding="utf-8")

    assert main(arguments) == 1
    assert not (folders / "out").exists(), "a missing PDF must be noticed before anything runs"

    (folders / f"{other}.pdf").write_bytes(pdf.read_bytes())
    caplog.clear()
    assert main(arguments) == 0

    (saved,) = folders.glob("out/overall/*/results.json")
    report = OverallReport.model_validate_json(saved.read_text(encoding="utf-8"))
    assert [document.document_id for document in report.documents] == [DOCUMENT, other]
    for document in report.documents:
        assert (folders / "out" / document.report).is_file()
    assert (saved.parent / "report.md").is_file()


@pytest.mark.usefixtures("pdf")
def test_a_mistyped_metric_keeps_the_results(folders: Path) -> None:
    code = main([DOCUMENT, "--parser", "pypdf", "--retriever", "bm25", "--metric", "nope"])

    assert code == 1
    assert len(list(folders.glob("out/*/*/results.json"))) == 1


def test_command_explains_what_is_missing(folders: Path, caplog: pytest.LogCaptureFixture) -> None:
    assert main(["nope"]) == 1
    assert main([DOCUMENT, "--parser", "nope"]) == 1
    assert main([DOCUMENT]) == 1
    (folders / f"{DOCUMENT}.yaml").unlink()
    assert main([DOCUMENT]) == 1

    output = caplog.text
    assert "unknown document 'nope'" in output
    assert "unknown parser 'nope'" in output
    assert "run `make corpus`" in output
    assert f"{DOCUMENT}.yaml" in output
