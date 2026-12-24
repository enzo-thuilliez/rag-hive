"""Runs a grid of configs on one document, scores each and saves what it retrieved."""

import asyncio
import logging
from collections.abc import Sequence
from pathlib import Path
from statistics import fmean

from pydantic import Field

from rag_hive.benchmark.models import PipelineConfig, PipelineRun
from rag_hive.benchmark.pipeline import PipelineRunner
from rag_hive.core.data import DataModel
from rag_hive.evaluation.golden import GoldenQuestion
from rag_hive.evaluation.metrics.retrieval import RetrievalScores
from rag_hive.evaluation.scoring import extracted_share, score_questions

logger = logging.getLogger("rag_hive.benchmark")


class ConfigResult(DataModel):
    """Scores and costs of one config, or why it failed."""

    config: PipelineConfig
    scores: RetrievalScores | None = Field(
        default=None, description="None when the config failed or no question is answerable."
    )
    error: str | None = None
    extracted_share: float | None = Field(
        default=None,
        ge=0,
        le=1,
        description="Share of the expected passages present in the parser's text: about the best "
        "recall the pipeline could reach.",
    )
    chunk_count: int = Field(default=0, ge=0)
    parse_seconds: float = Field(default=0, ge=0)
    index_seconds: float = Field(default=0, ge=0)
    mean_latency_ms: float = Field(default=0, ge=0, description="Per question.")


async def run_grid(  # noqa: PLR0913 -- the scoring settings are keyword-only
    runner: PipelineRunner,
    grid: Sequence[PipelineConfig],
    questions: Sequence[GoldenQuestion],
    *,
    ks: Sequence[int],
    token_budgets: Sequence[int],
    raw_dir: Path,
) -> list[ConfigResult]:
    """Run and score every config, one at a time so their timings compare.

    A config that fails is logged and returned with its error, and the others go on.

    Args:
        runner: Runs configs on the document.
        grid: The configs.
        questions: Golden questions about the document.
        ks: Cut-offs of the @k metrics.
        token_budgets: Budgets of `recall_at_tokens`.
        raw_dir: Directory that gets one JSON file per config, with every chunk retrieved.

    Returns:
        One result per config, in the order of `grid`.
    """
    await asyncio.to_thread(raw_dir.mkdir, parents=True, exist_ok=True)
    results = []
    for config in grid:
        label = " / ".join(filter(None, [config.parser, config.chunker, config.embedder]))
        label = f"{config.id}: {label} / {config.retriever}"
        try:
            run = await runner.run(config, questions, top_k=max(ks), min_tokens=max(token_budgets))
            result = await _score(runner, config, run, questions, ks, token_budgets)
        except Exception as error:  # noqa: BLE001 -- any component can fail in its own way
            reason = str(error) or type(error).__name__
            logger.error("FAIL %s: %s", label, reason)  # noqa: TRY400
            results.append(ConfigResult(config=config, error=reason))
            continue
        path = raw_dir / f"{config.id}.json"
        await asyncio.to_thread(path.write_text, run.model_dump_json(indent=2), "utf-8")
        logger.info("OK   %s (%d chunks)", label, run.chunk_count)
        results.append(result)
    return results


async def _score(  # noqa: PLR0913, PLR0917 -- private, called once
    runner: PipelineRunner,
    config: PipelineConfig,
    run: PipelineRun,
    questions: Sequence[GoldenQuestion],
    ks: Sequence[int],
    token_budgets: Sequence[int],
) -> ConfigResult:
    """Score one run."""
    retrieved = {item.question_id: [hit.chunk for hit in item.hits] for item in run.retrievals}
    document = await runner.parsed(config)
    return ConfigResult(
        config=config,
        scores=await asyncio.to_thread(score_questions, questions, retrieved, ks, token_budgets),
        extracted_share=await asyncio.to_thread(extracted_share, document, questions),
        chunk_count=run.chunk_count,
        parse_seconds=run.parse_seconds,
        index_seconds=run.index_seconds,
        mean_latency_ms=fmean(item.latency_ms for item in run.retrievals),
    )
