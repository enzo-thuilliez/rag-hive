"""`make bench`: run every pipeline config on corpus documents, score and rank them.

Writes `results.json`, `report.md` and the retrieved chunks of each document under
`Settings.benchmark_dir`. With several documents, also writes one ranking over all of them.

Needs each document's PDF (`make corpus`) and its golden set. Exits 0 when at least one config
was scored, 1 otherwise.
"""

import argparse
import asyncio
import logging
import sys
from collections.abc import Sequence
from datetime import UTC, datetime
from pathlib import Path

from rag_hive.benchmark.available import available_components
from rag_hive.benchmark.grid import build_grid
from rag_hive.benchmark.models import PipelineConfig
from rag_hive.benchmark.overall import rank_overall, render_overall
from rag_hive.benchmark.pipeline import PipelineRunner
from rag_hive.benchmark.report import BenchmarkReport, package_versions, render_markdown
from rag_hive.benchmark.runner import run_grid
from rag_hive.chunkers import chunker_registry
from rag_hive.config import Settings, get_settings
from rag_hive.corpus.download import document_path, sha256_of
from rag_hive.corpus.manifest import load_manifest
from rag_hive.corpus.models import CorpusEntry
from rag_hive.embedders import embedder_registry
from rag_hive.evaluation.golden import load_golden_set
from rag_hive.evaluation.ranking import UnknownMetricError
from rag_hive.parsers import parser_registry
from rag_hive.rerankers import reranker_registry
from rag_hive.retrievers import retriever_registry

logger = logging.getLogger("rag_hive.benchmark")

_FOLDER_FORMAT = "%Y%m%dT%H%M%SZ"
"""Name of a benchmark's folder, from its start."""


def _arguments(argv: Sequence[str] | None) -> argparse.Namespace:
    """Parse the command line. Component options can be repeated; none means all that can run."""
    parser = argparse.ArgumentParser(prog="python -m rag_hive.benchmark", description=__doc__)
    parser.add_argument(
        "documents", nargs="+", help="ids of documents in the corpus manifest, ranked together"
    )
    for kind, names in {
        "parser": parser_registry.names(),
        "chunker": chunker_registry.names(),
        "embedder": embedder_registry.names(),
        "retriever": retriever_registry.names(),
    }.items():
        parser.add_argument(f"--{kind}", action="append", help=f"repeatable: {', '.join(names)}")
    parser.add_argument(
        "--reranker",
        action="append",
        help="repeatable; compares every pipeline with and without it: "
        + ", ".join(reranker_registry.names()),
    )
    parser.add_argument(
        "--metric", help="ranks the table, e.g. `ndcg@5` or `mrr`; default: first token budget"
    )
    return parser.parse_args(argv)


async def _run(settings: Settings, args: argparse.Namespace) -> bool:
    """Run the benchmark. Returns whether at least one config was scored.

    Raises:
        FileNotFoundError: If a PDF or a golden set is missing. Nothing has run then.
        LookupError: If a document or a component is unknown.
    """
    entries = {entry.id: entry for entry in load_manifest(settings.corpus_manifest_path)}
    documents = list(dict.fromkeys(args.documents))
    if unknown := [document for document in documents if document not in entries]:
        msg = f"unknown document {unknown[0]!r} (in the manifest: {', '.join(sorted(entries))})"
        raise LookupError(msg)
    rerankers = [None, *(args.reranker or [])]
    available = await asyncio.to_thread(available_components)
    grid = build_grid(
        args.parser, args.chunker, args.embedder, args.retriever, rerankers, available=available
    )
    # A kind chosen by name was not reduced to what can run.
    left_out = [str(item) for item in available.left_out if not getattr(args, item.kind)]
    if left_out:
        logger.info("Left out: %s", "; ".join(left_out))
    metric = args.metric or f"recall@{settings.benchmark_token_budgets[0]} tokens"
    started = datetime.now(UTC)
    # Checked for every document first: a missing file must not show up after an hour.
    paths = {document: _paths(settings, entries[document]) for document in documents}
    reports = []
    for document in documents:
        report, report_path = await _benchmark(
            settings, entries[document], *paths[document], grid, left_out, metric
        )
        reports.append((report, str(report_path.relative_to(settings.benchmark_dir))))
    if len(reports) > 1:
        overall = rank_overall(reports, metric, started)
        output_dir = settings.benchmark_dir / "overall" / started.strftime(_FOLDER_FORMAT)
        output_dir.mkdir(parents=True, exist_ok=True)
        (output_dir / "results.json").write_text(
            overall.model_dump_json(indent=2), encoding="utf-8"
        )
        table = render_overall(overall)
        (output_dir / "report.md").write_text(table, encoding="utf-8")
        logger.info("\n%s\nSaved in %s", table, output_dir)
    return any(result.scores is not None for report, _ in reports for result in report.results)


def _paths(settings: Settings, entry: CorpusEntry) -> tuple[Path, Path]:
    """Return a document's golden set and PDF.

    Raises:
        FileNotFoundError: If one is missing.
    """
    golden_path = settings.golden_dir / f"{entry.id}.yaml"
    if not golden_path.is_file():
        msg = f"{golden_path} is missing: {entry.id} has no golden set"
        raise FileNotFoundError(msg)
    folder = settings.corpus_raw_dir if entry.derivation is None else settings.corpus_derived_dir
    pdf_path = document_path(entry, folder)
    if not pdf_path.is_file():
        msg = f"{pdf_path} is missing: run `make corpus`"
        raise FileNotFoundError(msg)
    return golden_path, pdf_path


async def _benchmark(  # noqa: PLR0913, PLR0917 -- private, called once
    settings: Settings,
    entry: CorpusEntry,
    golden_path: Path,
    pdf_path: Path,
    grid: Sequence[PipelineConfig],
    left_out: list[str],
    metric: str,
) -> tuple[BenchmarkReport, Path]:
    """Run the grid on one document. Returns its report and where its table was saved.

    Raises:
        UnknownMetricError: If the results don't hold that metric.
    """
    questions = load_golden_set(golden_path)
    pages = entry.selected_pages() if entry.page_range else None
    started = datetime.now(UTC)
    output_dir = settings.benchmark_dir / entry.id / started.strftime(_FOLDER_FORMAT)
    logger.info("%s: %d configs, %d questions", entry.id, len(grid), len(questions))
    results = await run_grid(
        PipelineRunner(pdf_path, pages, settings.parsed_dir),
        grid,
        questions,
        ks=settings.benchmark_ks,
        token_budgets=settings.benchmark_token_budgets,
        raw_dir=output_dir / "raw",
    )
    report = BenchmarkReport(
        document_id=entry.id,
        document_sha256=await asyncio.to_thread(sha256_of, pdf_path),
        golden_sha256=await asyncio.to_thread(sha256_of, golden_path),
        pages=pages,
        question_count=sum(bool(question.expected_passages) for question in questions),
        ks=settings.benchmark_ks,
        token_budgets=settings.benchmark_token_budgets,
        started_at=started,
        packages=package_versions(),
        left_out=left_out,
        results=results,
    )
    # The JSON comes first: a mistyped metric must not lose the results.
    (output_dir / "results.json").write_text(report.model_dump_json(indent=2), encoding="utf-8")
    table = render_markdown(report, metric)
    path = output_dir / "report.md"
    path.write_text(table, encoding="utf-8")
    logger.info("\n%s\nSaved in %s", table, output_dir)
    return report, path


def main(argv: Sequence[str] | None = None) -> int:
    """Parse arguments, run the benchmark and return the process exit code."""
    args = _arguments(argv)
    logging.basicConfig(level=logging.INFO, format="%(message)s", stream=sys.stdout)
    try:
        return 0 if asyncio.run(_run(get_settings(), args)) else 1
    except (FileNotFoundError, LookupError, UnknownMetricError) as error:
        logger.error("%s", error)  # noqa: TRY400 -- a wrong argument needs no traceback
        return 1


if __name__ == "__main__":
    sys.exit(main())
