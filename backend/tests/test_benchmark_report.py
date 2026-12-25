from datetime import UTC, datetime

import pytest

from rag_hive.benchmark.models import PipelineConfig
from rag_hive.benchmark.report import BenchmarkReport, package_versions, render_markdown
from rag_hive.benchmark.runner import ConfigResult
from rag_hive.evaluation.metrics.retrieval import RetrievalScores, score_retrieval
from rag_hive.evaluation.ranking import UnknownMetricError, is_tied, metric_names, question_values
from rag_hive.evaluation.span_matching import SpanMatch


def scores(found: int, total: int = 20) -> RetrievalScores:
    """Scores of a config that finds the passage of the first `found` questions, at rank 1."""
    matches = {
        f"q{n}": SpanMatch(1, (frozenset({0} if n < found else set()),), (100,))
        for n in range(total)
    }
    return score_retrieval(matches, [1], [200])


def result(number: int, found: int | None, error: str | None = None) -> ConfigResult:
    return ConfigResult(
        config=PipelineConfig(
            id=f"cfg-{number}",
            parser="pypdf",
            chunker="fixed",
            embedder=None if number % 2 else "sentence-transformers",
            retriever="bm25" if number % 2 else "dense",
        ),
        scores=None if found is None else scores(found),
        error=error,
        extracted_share=None if found is None else 0.95,
        chunk_count=12,
        parse_seconds=1.25,
        index_seconds=0.5,
        mean_latency_ms=3,
    )


REPORT = BenchmarkReport(
    document_id="doc",
    document_sha256="0" * 64,
    golden_sha256="1" * 64,
    pages=None,
    question_count=20,
    ks=[1],
    token_budgets=[200],
    started_at=datetime(2026, 1, 2, 3, 4, tzinfo=UTC),
    packages={"pypdf": "1.0"},
    results=[result(1, 5), result(2, 18), result(3, 17), result(4, None, "no\nmodel")],
)

TABLE = """\
# Benchmark: doc

20 questions, 2026-01-02 03:04 UTC. Ranked by recall@200 tokens.

| # | Parser | Chunker | Embedder | Retriever | recall@200 tokens | MRR | Extracted | Chunks \
| Index (s) | Query (ms) |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 1 | pypdf | fixed | sentence-transformers | dense | 0.90 | 0.90 | 95% | 12 | 1.8 | 3.0 |
| 2 = | pypdf | fixed | - | bm25 | 0.85 | 0.85 | 95% | 12 | 1.8 | 3.0 |
| 3 | pypdf | fixed | - | bm25 | 0.25 | 0.25 | 95% | 12 | 1.8 | 3.0 |

`=`: these questions cannot separate the config from the first one (paired bootstrap, 95%). \
*Extracted*: share of the expected passages present in the parser's text.

## Failed

- cfg-4 (pypdf, fixed, sentence-transformers, dense): no model
"""


def test_table_from_a_fixed_report() -> None:
    assert render_markdown(REPORT, "recall@200 tokens") == TABLE


def test_report_survives_a_round_trip() -> None:
    assert BenchmarkReport.model_validate_json(REPORT.model_dump_json()) == REPORT


def test_a_report_without_any_score_still_lists_the_failures() -> None:
    failed = REPORT.model_copy(update={"results": REPORT.results[-1:]})

    assert "cfg-4" in render_markdown(failed, "mrr")


def test_every_metric_can_be_read_by_name() -> None:
    names = metric_names(scores(5))

    assert names == ["recall@200 tokens", "recall@1", "hit_rate@1", "ndcg@1", "mrr"]
    assert all(sum(question_values(scores(5), name)) == 5 for name in names)


def test_unknown_metrics_are_rejected() -> None:
    with pytest.raises(UnknownMetricError, match=r"'recall@7' \(available: recall@200 tokens"):
        render_markdown(REPORT, "recall@7")


def test_ties_depend_on_the_number_of_questions() -> None:
    better, worse = [1.0, 1.0, 1.0, 0.0], [1.0, 1.0, 0.0, 0.0]

    assert is_tied(better, worse)
    assert not is_tied(better * 10, worse * 10)
    assert is_tied(better, better)
    with pytest.raises(ValueError, match="same questions"):
        is_tied([1.0], [])


def test_versions_leave_out_missing_packages() -> None:
    versions = package_versions()

    assert "pypdf" in versions
    assert "" not in versions.values()
