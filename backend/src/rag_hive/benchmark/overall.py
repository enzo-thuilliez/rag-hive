"""One ranking over several documents (ADR-015). Every document weighs the same."""

from collections.abc import Sequence
from statistics import fmean

from pydantic import AwareDatetime, Field

from rag_hive.benchmark.models import PipelineConfig
from rag_hive.benchmark.report import BenchmarkReport
from rag_hive.core.data import DataModel
from rag_hive.evaluation.ranking import is_tied_over, question_values


class OverallDocument(DataModel):
    """A document of the ranking."""

    document_id: str
    question_count: int = Field(ge=0)
    report: str = Field(description="Its own report, relative to the benchmark folder.")
    counted: bool = Field(description="False when no config could be scored on it.")


class OverallResult(DataModel):
    """One config over every document that counts."""

    config: PipelineConfig
    score: float = Field(description="Mean of its scores on each document.")
    by_document: dict[str, float]
    tied_with_best: bool = Field(description="The questions can't separate it from the first one.")


class OverallReport(DataModel):
    """The ranking of a benchmark on several documents."""

    metric: str
    started_at: AwareDatetime
    documents: list[OverallDocument]
    results: list[OverallResult] = Field(description="Best first.")
    unranked: list[str] = Field(description="Configs that failed on a document, and where.")


def rank_overall(
    reports: Sequence[tuple[BenchmarkReport, str]], metric: str, started_at: AwareDatetime
) -> OverallReport:
    """Rank the configs that were scored on every document.

    A config that failed on one of them is left out: its mean would be over other questions. A
    document on which no config was scored is left out too, or nothing could be ranked.

    Args:
        reports: One report per document, with the path to show for it. They ran the same grid.
        metric: What to rank on, e.g. `recall@2000 tokens`.
        started_at: Start of the benchmark.

    Raises:
        UnknownMetricError: If the results don't hold that metric.
    """
    values = {
        report.document_id: {
            result.config.id: question_values(result.scores, metric)
            for result in report.results
            if result.scores is not None
        }
        for report, _ in reports
    }
    counted = [document_id for document_id, scores in values.items() if scores]
    ranked: list[tuple[PipelineConfig, list[list[float]]]] = []
    unranked = []
    for config in (result.config for result in reports[0][0].results) if counted else ():
        failed = [document_id for document_id in counted if config.id not in values[document_id]]
        if failed:
            unranked.append(
                f"{config.id} ({', '.join(config.components)}): failed on {', '.join(failed)}"
            )
        else:
            ranked.append((config, [values[document_id][config.id] for document_id in counted]))
    ranked.sort(key=lambda item: -_score(item[1]))
    return OverallReport(
        metric=metric,
        started_at=started_at,
        documents=[
            OverallDocument(
                document_id=report.document_id,
                question_count=report.question_count,
                report=path,
                counted=report.document_id in counted,
            )
            for report, path in reports
        ],
        results=[
            OverallResult(
                config=config,
                score=_score(scores),
                by_document=dict(zip(counted, map(fmean, scores), strict=True)),
                tied_with_best=position > 0 and is_tied_over(ranked[0][1], scores),
            )
            for position, (config, scores) in enumerate(ranked)
        ],
        unranked=unranked,
    )


def _score(scores: Sequence[Sequence[float]]) -> float:
    """Return the mean of the documents' means."""
    return fmean(map(fmean, scores))


def render_overall(report: OverallReport) -> str:
    """Return the ranking as Markdown, with a column per document."""
    counted = [document for document in report.documents if document.counted]
    questions = sum(document.question_count for document in counted)
    header = ["#", "Parser", "Chunker", "Embedder", "Retriever", "Overall"]
    header += [document.document_id for document in counted]
    lines = [
        f"# Benchmark: {len(counted)} documents",
        "",
        (
            f"{questions} questions, {report.started_at:%Y-%m-%d %H:%M} UTC. "
            f"Ranked by {report.metric}."
        ),
        "",
        f"| {' | '.join(header)} |",
        f"| {' | '.join('---' for _ in header)} |",
    ]
    for rank, result in enumerate(report.results, start=1):
        config = result.config
        cells = [
            f"{rank} =" if result.tied_with_best else str(rank),
            config.parser,
            config.chunker,
            config.embedder or "-",
            f"{config.retriever} + {config.reranker}" if config.reranker else config.retriever,
            f"{result.score:.2f}",
            *(f"{score:.2f}" for score in result.by_document.values()),
        ]
        lines.append(f"| {' | '.join(cells)} |")
    lines += [
        "",
        (
            "*Overall*: mean of the documents' scores, each weighs the same whatever its number of "
            "questions. `=`: these questions cannot separate the config from the first one (paired "
            "bootstrap within each document, 95%)."
        ),
        "",
        "## Documents",
        "",
    ]
    lines += [
        f"- {document.document_id}: {document.question_count} questions, `{document.report}`"
        + ("" if document.counted else ". Not counted: no pipeline was scored on it")
        for document in report.documents
    ]
    if report.unranked:
        lines += ["", "## Not ranked", "", *(f"- {item}" for item in report.unranked)]
    return "\n".join(lines) + "\n"
