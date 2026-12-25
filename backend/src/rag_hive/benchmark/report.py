"""The report of a benchmark run: a JSON file to reproduce it and a ranked Markdown table."""

from collections.abc import Sequence
from importlib.metadata import PackageNotFoundError, version
from statistics import fmean

from pydantic import AwareDatetime, Field, PositiveInt

from rag_hive.benchmark.runner import ConfigResult
from rag_hive.core.data import DataModel
from rag_hive.evaluation.ranking import is_tied, question_values

_PACKAGES = (
    "rag-hive",
    "pypdf",
    "pdfplumber",
    "sentence-transformers",
    "torch",
)


class BenchmarkReport(DataModel):
    """Results of a run and what is needed to reproduce it."""

    document_id: str
    document_sha256: str
    golden_sha256: str = Field(description="SHA-256 of the golden set file.")
    pages: list[int] | None = Field(description="Pages read. None: the whole document.")
    question_count: int = Field(ge=0, description="Answerable questions, the ones scored.")
    ks: list[PositiveInt]
    token_budgets: list[PositiveInt]
    started_at: AwareDatetime
    packages: dict[str, str] = Field(description="Versions of the packages that change results.")
    left_out: list[str] = Field(
        default=[], description="Components not benchmarked because they can't run here, and why."
    )
    results: list[ConfigResult]


def package_versions() -> dict[str, str]:
    """Return the version of each installed package that can change the results."""
    versions = {}
    for name in _PACKAGES:
        try:
            versions[name] = version(name)
        except PackageNotFoundError:
            continue
    return versions


def rank_results(results: Sequence[ConfigResult], metric: str) -> list[tuple[ConfigResult, bool]]:
    """Return the scored configs, best first, each with whether it is tied with the first.

    Raises:
        UnknownMetricError: If the results don't hold that metric.
    """
    values = {
        result.config.id: question_values(result.scores, metric)
        for result in results
        if result.scores is not None
    }
    scored = [result for result in results if result.config.id in values]
    scored.sort(key=lambda result: -fmean(values[result.config.id]))
    if not scored:
        return []
    best = values[scored[0].config.id]
    return [
        (result, position > 0 and is_tied(best, values[result.config.id]))
        for position, result in enumerate(scored)
    ]


def render_markdown(report: BenchmarkReport, metric: str) -> str:
    """Return the report as Markdown, with configs ranked by `metric`.

    Raises:
        UnknownMetricError: If the results don't hold that metric.
    """
    ranked = rank_results(report.results, metric)
    lines = [
        f"# Benchmark: {report.document_id}",
        "",
        (
            f"{report.question_count} questions, {report.started_at:%Y-%m-%d %H:%M} UTC. "
            f"Ranked by {metric}."
        ),
        "",
        (
            f"| # | Parser | Chunker | Embedder | Retriever | {metric} | MRR | Extracted | Chunks "
            "| Index (s) | Query (ms) |"
        ),
        "| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |",
    ]
    for rank, (result, tied) in enumerate(ranked, start=1):
        config, scores = result.config, result.scores
        if scores is None:
            continue
        cells = [
            f"{rank} =" if tied else str(rank),
            config.parser,
            config.chunker,
            config.embedder or "-",
            f"{config.retriever} + {config.reranker}" if config.reranker else config.retriever,
            f"{fmean(question_values(scores, metric)):.2f}",
            f"{scores.mrr:.2f}",
            "-" if result.extracted_share is None else f"{result.extracted_share:.0%}",
            str(result.chunk_count),
            f"{result.parse_seconds + result.index_seconds:.1f}",
            f"{result.mean_latency_ms:.1f}",
        ]
        lines.append(f"| {' | '.join(cells)} |")
    lines += [
        "",
        (
            "`=`: these questions cannot separate the config from the first one (paired bootstrap, "
            "95%). *Extracted*: share of the expected passages present in the parser's text."
        ),
    ]
    if report.left_out:
        lines += ["", "## Left out", "", *(f"- {item}" for item in report.left_out)]
    failed = [result for result in report.results if result.error is not None]
    if failed:
        lines += ["", "## Failed", ""]
        lines += [
            f"- {result.config.id} ({', '.join(result.config.components)}): "
            + " ".join(result.error.split() if result.error else [])
            for result in failed
        ]
    return "\n".join(lines) + "\n"
