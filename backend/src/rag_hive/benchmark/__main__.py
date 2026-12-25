"""`make bench`: run every pipeline config on a corpus document, score and rank them.

Writes `results.json`, `report.md` and the retrieved chunks under `Settings.benchmark_dir`.

Needs the document's PDF (`make corpus`) and its golden set. Exits 0 when at least one config
was scored, 1 otherwise.
"""

import argparse
import asyncio
import logging
import sys
from collections.abc import Sequence
from datetime import UTC, datetime

from rag_hive.benchmark.available import available_components
from rag_hive.benchmark.grid import build_grid
from rag_hive.benchmark.pipeline import PipelineRunner
from rag_hive.benchmark.report import BenchmarkReport, package_versions, render_markdown
from rag_hive.benchmark.runner import run_grid
from rag_hive.chunkers import chunker_registry
from rag_hive.config import Settings, get_settings
from rag_hive.corpus.download import document_path, sha256_of
from rag_hive.corpus.manifest import load_manifest
from rag_hive.embedders import embedder_registry
from rag_hive.evaluation.golden import load_golden_set
from rag_hive.evaluation.ranking import UnknownMetricError
from rag_hive.parsers import parser_registry
from rag_hive.rerankers import reranker_registry
from rag_hive.retrievers import retriever_registry

logger = logging.getLogger("rag_hive.benchmark")


def _arguments(argv: Sequence[str] | None) -> argparse.Namespace:
    """Parse the command line. Component options can be repeated; none means all that can run."""
    parser = argparse.ArgumentParser(prog="python -m rag_hive.benchmark", description=__doc__)
    parser.add_argument("document", help="id of a document in the corpus manifest")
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
        FileNotFoundError: If the PDF or the golden set is missing.
        LookupError: If the document or a component is unknown.
    """
    entries = {entry.id: entry for entry in load_manifest(settings.corpus_manifest_path)}
    if args.document not in entries:
        msg = f"unknown document {args.document!r} (in the manifest: {', '.join(sorted(entries))})"
        raise LookupError(msg)
    entry = entries[args.document]
    rerankers = [None, *(args.reranker or [])]
    available = await asyncio.to_thread(available_components)
    grid = build_grid(
        args.parser, args.chunker, args.embedder, args.retriever, rerankers, available=available
    )
    # A kind chosen by name was not reduced to what can run.
    left_out = [str(item) for item in available.left_out if not getattr(args, item.kind)]
    if left_out:
        logger.info("Left out: %s", "; ".join(left_out))
    golden_path = settings.golden_dir / f"{entry.id}.yaml"
    questions = load_golden_set(golden_path)
    folder = settings.corpus_raw_dir if entry.derivation is None else settings.corpus_derived_dir
    pdf_path = document_path(entry, folder)
    if not pdf_path.is_file():
        msg = f"{pdf_path} is missing: run `make corpus`"
        raise FileNotFoundError(msg)

    metric = args.metric or f"recall@{settings.benchmark_token_budgets[0]} tokens"
    pages = entry.selected_pages() if entry.page_range else None
    started = datetime.now(UTC)
    output_dir = settings.benchmark_dir / entry.id / started.strftime("%Y%m%dT%H%M%SZ")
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
    (output_dir / "report.md").write_text(table, encoding="utf-8")
    logger.info("\n%s\nSaved in %s", table, output_dir)
    return any(result.scores is not None for result in results)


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
