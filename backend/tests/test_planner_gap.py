"""The Planner's grid against random ones, on made-up scores."""

from datetime import UTC, datetime
from pathlib import Path

import pytest

from rag_hive.agents.planner import ComponentChoice, Plan
from rag_hive.agents.state import WorkflowState
from rag_hive.benchmark.grid import build_grid
from rag_hive.benchmark.planner_gap import IncomparableError, describe, main, planner_gap
from rag_hive.benchmark.report import BenchmarkReport
from rag_hive.benchmark.runner import ConfigResult
from rag_hive.config import get_settings
from rag_hive.evaluation.metrics.retrieval import QuestionScores, RetrievalScores
from rag_hive.runs.store import RunStore, SavedRun

QUESTIONS = 40
CHUNKERS = ["fixed", "markdown-header", "parent-child", "recursive"]


def scores(found: int) -> RetrievalScores:
    """Score a pipeline that finds the answer to the first `found` questions."""
    return RetrievalScores(
        question_count=QUESTIONS,
        questions=[
            QuestionScores(
                question_id=f"q{number}",
                recall_at_tokens={100: float(number < found)},
                recall_at_k={},
                hit_rate_at_k={},
                ndcg_at_k={},
                reciprocal_rank=0.5,
            )
            for number in range(QUESTIONS)
        ],
        recall_at_tokens={100: found / QUESTIONS},
        recall_at_k={},
        hit_rate_at_k={},
        ndcg_at_k={},
        mrr=0.5,
    )


def report(found: dict[str, int]) -> BenchmarkReport:
    """Build the report of a grid where only the chunker matters."""
    return BenchmarkReport(
        document_id="doc",
        document_sha256="",
        golden_sha256="",
        pages=None,
        question_count=QUESTIONS,
        ks=[],
        token_budgets=[100],
        started_at=datetime(2026, 1, 1, tzinfo=UTC),
        packages={},
        results=[
            ConfigResult(config=config, scores=scores(found[config.chunker]))
            for config in build_grid(["pypdf", "pdfplumber"], CHUNKERS, retrievers=["bm25"])
        ],
    )


CLEAR = report({"fixed": 10, "markdown-header": 10, "parent-child": 10, "recursive": 36})
METRIC = "recall@100 tokens"


def test_a_planner_that_finds_the_best_chunker_beats_chance() -> None:
    gap = planner_gap(CLEAR, build_grid(["pypdf"], ["recursive"], retrievers=["bm25"]), METRIC)

    assert gap.grids == 2 * 4
    assert gap.planner_best == gap.overall_best == pytest.approx(0.9)
    assert gap.random_best == pytest.approx((0.9 + 3 * 0.25) / 4)
    assert gap.beaten == pytest.approx(6 / 7)
    assert gap.low > 0
    assert "better than chance" in describe("r1", gap)


def test_a_planner_that_misses_it_does_worse() -> None:
    gap = planner_gap(CLEAR, build_grid(["pypdf"], ["fixed"], retrievers=["bm25"]), METRIC)

    assert gap.high < 0
    assert gap.beaten == 0
    assert "worse than chance" in describe("r1", gap)


def test_equal_pipelines_say_nothing_about_the_planner() -> None:
    same = report(dict.fromkeys(CHUNKERS, 20))
    gap = planner_gap(same, build_grid(["pypdf"], ["fixed"], retrievers=["bm25"]), METRIC)

    assert gap.low <= 0 <= gap.high
    assert "can't tell" in describe("r1", gap)


def test_what_cannot_be_compared_is_refused() -> None:
    with pytest.raises(IncomparableError, match="no score for: pypdf / page / bm25"):
        planner_gap(CLEAR, build_grid(["pypdf"], ["page"], retrievers=["bm25"]), METRIC)
    with pytest.raises(IncomparableError, match="took everything"):
        planner_gap(CLEAR, [result.config for result in CLEAR.results], METRIC)


def test_the_command_reads_a_report_and_saved_runs(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch, caplog: pytest.LogCaptureFixture
) -> None:
    monkeypatch.setenv("RUN_DIR", str(tmp_path / "runs"))
    get_settings.cache_clear()
    results = tmp_path / "results.json"
    results.write_text(CLEAR.model_dump_json())
    store = RunStore(tmp_path / "runs")
    plan = Plan(
        configs=build_grid(["pypdf"], ["recursive"], retrievers=["bm25"]), rationale="Sections."
    )
    only = ComponentChoice(parsers=["pypdf"], chunkers=["recursive"], retrievers=["bm25"])
    for run_id, document_id, allowed in (
        ("good", "doc", None),
        ("other", "another", None),
        ("chosen", "doc", only),
    ):
        store.create(SavedRun(run_id=run_id, document_id=document_id, started_at=CLEAR.started_at))
        store.finish(
            WorkflowState(
                run_id=run_id,
                document_id=document_id,
                pdf_path=Path("x.pdf"),
                ks=[1],
                token_budgets=[100],
                plan=plan,
                allowed=allowed,
            )
        )

    caplog.set_level("INFO")
    codes = [main([str(results), run]) for run in ("good", "other", "chosen", "missing")]

    get_settings.cache_clear()
    assert codes == [0, 1, 1, 1]
    assert "The Planner chose better than chance." in caplog.text
