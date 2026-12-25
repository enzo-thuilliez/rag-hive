"""One ranking over several documents: each weighs the same."""

from datetime import UTC, datetime

import pytest

from rag_hive.benchmark.overall import OverallReport, rank_overall, render_overall
from rag_hive.benchmark.report import BenchmarkReport
from rag_hive.evaluation.ranking import UnknownMetricError, is_tied, is_tied_over
from tests.test_benchmark_report import REPORT, scores
from tests.test_benchmark_report import result as config_result

STARTED = datetime(2026, 1, 2, 3, 4, tzinfo=UTC)


def report(document_id: str, total: int, *found: int | None) -> BenchmarkReport:
    """A document with `total` questions, and how many each config found. None: it failed."""
    results = [
        config_result(number, None, None if count is not None else "boom").model_copy(
            update={"scores": None if count is None else scores(count, total)}
        )
        for number, count in enumerate(found, start=1)
    ]
    return REPORT.model_copy(
        update={"document_id": document_id, "question_count": total, "results": results}
    )


def ranked(*reports: BenchmarkReport, metric: str = "mrr") -> OverallReport:
    pairs = [(item, f"{item.document_id}/report.md") for item in reports]
    return rank_overall(pairs, metric, STARTED)


def test_a_long_golden_set_does_not_hide_the_short_one() -> None:
    # Pooled, cfg-1 would win: 90 + 2 questions found, against 80 + 8.
    overall = ranked(report("long", 100, 90, 80), report("short", 10, 2, 8))

    assert [item.config.id for item in overall.results] == ["cfg-2", "cfg-1"]
    assert overall.results[0].score == pytest.approx(0.8)
    assert overall.results[1].by_document == {"long": 0.9, "short": 0.2}


def test_more_documents_can_separate_what_one_cannot() -> None:
    small = [report(f"doc-{n}", 20, 12, 9) for n in range(4)]

    assert not ranked(*small).results[1].tied_with_best
    # Every document has the same questions, so one is a fair sample of what it can tell alone.
    one = ranked(report("a", 20, 12, 10), report("b", 20, 10, 12))
    assert one.results[1].tied_with_best


def test_one_document_gives_the_usual_ties() -> None:
    best, other = [1.0] * 9 + [0.0], [1.0] * 6 + [0.0] * 4

    assert is_tied_over([best], [other]) == is_tied(best, other)
    wrongs: list[list[list[float]]] = [[], [[]], [best, best], [best[1:]]]
    for wrong in wrongs:
        with pytest.raises(ValueError, match="the same questions"):
            is_tied_over([best], wrong)


def test_a_config_that_failed_somewhere_is_not_ranked() -> None:
    overall = ranked(report("a", 20, 5, 9), report("b", 20, None, 9), report("c", 20, None, None))

    assert [item.config.id for item in overall.results] == ["cfg-2"]
    assert overall.unranked == ["cfg-1 (pypdf, fixed, bm25): failed on b"]
    assert [item.counted for item in overall.documents] == [True, True, False]


def test_the_report_shows_each_document() -> None:
    overall = ranked(report("a", 20, 5, 18), report("b", 10, 5, 9), report("c", 20, None, None))

    text = render_overall(overall)

    assert "# Benchmark: 2 documents\n\n30 questions, 2026-01-02 03:04 UTC. Ranked by mrr." in text
    assert "| Overall | a | b |" in text
    assert "| 1 | pypdf | fixed | sentence-transformers | dense | 0.90 | 0.90 | 0.90 |" in text
    assert "| pypdf | fixed | - | bm25 | 0.38 | 0.25 | 0.50 |" in text
    assert "- c: 20 questions, `c/report.md`. Not counted" in text


def test_nothing_to_rank() -> None:
    assert ranked(report("a", 20, None), report("b", 20, None)).results == []
    with pytest.raises(UnknownMetricError):
        ranked(report("a", 20, 5), metric="nope")
