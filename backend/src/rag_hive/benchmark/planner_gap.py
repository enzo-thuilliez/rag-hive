"""`make planner-gap`: does the Planner choose better than chance?

Reads the results of `make bench` on the full grid of a document, and runs of the dashboard on
the same document. No pipeline runs again: a grid is scored by the best pipeline it holds.
"""

import argparse
import logging
import random
import sys
from collections.abc import Sequence
from dataclasses import dataclass
from itertools import combinations, product
from pathlib import Path
from statistics import fmean

from pydantic import ValidationError

from rag_hive.benchmark.models import PipelineConfig
from rag_hive.benchmark.report import BenchmarkReport
from rag_hive.config import get_settings
from rag_hive.evaluation.ranking import UnknownMetricError, question_values
from rag_hive.events.bus import UnknownRunError
from rag_hive.runs.store import RunStore, UnreadableRunError

logger = logging.getLogger("rag_hive.benchmark")

_RESAMPLES = 1000
_SEED = 0
"""Fixed, so the same results always give the same report."""

type _Key = tuple[str, str, str]
"""Parser, chunker and retriever. The embedder comes from `Settings`, so it adds nothing."""


class IncomparableError(ValueError):
    """The run and the benchmark can't be compared."""


@dataclass(frozen=True, slots=True)
class PlannerGap:
    """How the Planner's grid compares with every grid of the same shape.

    Attributes:
        planner_best: Score of the best pipeline of the Planner's grid.
        random_best: The same for a grid drawn at random, on average.
        overall_best: Score of the best pipeline of the full grid.
        low: Lower end of the 95% interval of `planner_best - random_best`.
        high: Upper end of that interval.
        beaten: Share of the other grids whose best pipeline scores lower than the Planner's.
        grids: How many grids of that shape there are, the Planner's included.
    """

    planner_best: float
    random_best: float
    overall_best: float
    low: float
    high: float
    beaten: float
    grids: int


def planner_gap(report: BenchmarkReport, plan: Sequence[PipelineConfig], metric: str) -> PlannerGap:
    """Compare a plan with all grids of as many parsers, chunkers and retrievers.

    The interval is a bootstrap over the questions: they are drawn again and again with
    replacement, and each time every grid picks its best pipeline on them.

    Args:
        report: The full grid, scored on one document.
        plan: The Planner's pipelines on that document.
        metric: What the best pipeline is best at.

    Raises:
        IncomparableError: If a planned pipeline was not scored, or there is nothing to choose.
        UnknownMetricError: If the report doesn't hold that metric.
    """
    values = {
        _key(result.config): question_values(result.scores, metric)
        for result in report.results
        if result.scores is not None and result.config.reranker is None
    }
    planned = {_key(config) for config in plan}
    if absent := planned - values.keys():
        names = "; ".join(" / ".join(key) for key in sorted(absent))
        msg = f"the benchmark has no score for: {names}. Run it on the full grid"
        raise IncomparableError(msg)
    grids = _same_shape(planned, set(values))
    if len(grids) <= 1:
        msg = "the Planner took everything, so there is no other grid to compare with"
        raise IncomparableError(msg)

    questions = range(len(next(iter(values.values()))))
    means = {key: fmean(scores) for key, scores in values.items()}
    bests = [max(means[key] for key in grid) for grid in grids]
    mine = max(means[key] for key in planned)
    generator = random.Random(_SEED)  # noqa: S311 -- statistics, not security
    gaps = []
    for _ in range(_RESAMPLES):
        drawn = generator.choices(questions, k=len(questions))
        resampled = {key: fmean(scores[i] for i in drawn) for key, scores in values.items()}
        others = fmean(max(resampled[key] for key in grid) for grid in grids)
        gaps.append(max(resampled[key] for key in planned) - others)
    gaps.sort()
    margin = _RESAMPLES // 40
    return PlannerGap(
        planner_best=mine,
        random_best=fmean(bests),
        overall_best=max(means.values()),
        low=gaps[margin],
        high=gaps[-margin - 1],
        beaten=sum(best < mine for best in bests) / (len(grids) - 1),
        grids=len(grids),
    )


def _key(config: PipelineConfig) -> _Key:
    return config.parser, config.chunker, config.retriever


def _same_shape(planned: set[_Key], scored: set[_Key]) -> list[list[_Key]]:
    """Return every grid with as many parsers, chunkers and retrievers as the planned one."""
    choices = []
    for stage in range(3):
        size = len({key[stage] for key in planned})
        choices.append(list(combinations(sorted({key[stage] for key in scored}), size)))
    grids = ([key for key in product(*grid) if key in scored] for grid in product(*choices))
    # ColPali without its page chunker, for example, makes an empty grid.
    return [grid for grid in grids if grid]


def describe(run_id: str, gap: PlannerGap) -> str:
    """Say what the comparison shows, in plain words."""
    difference = gap.planner_best - gap.random_best
    if gap.low > 0:
        verdict = "The Planner chose better than chance."
    elif gap.high < 0:
        verdict = "The Planner chose worse than chance."
    else:
        verdict = "These questions can't tell the Planner from chance."
    return (
        f"Run {run_id}\n"
        f"  best pipeline of the Planner's grid: {gap.planner_best:.2f}\n"
        f"  of a random grid of that shape: {gap.random_best:.2f} on average ({gap.grids} grids)\n"
        f"  of the full grid: {gap.overall_best:.2f}\n"
        f"  gap: {difference:+.3f}, 95% interval {gap.low:+.3f} to {gap.high:+.3f}; "
        f"it beats {gap.beaten:.0%} of the other grids\n"
        f"  {verdict}"
    )


def main(argv: Sequence[str] | None = None) -> int:
    """Parse arguments, print one comparison per run and return the process exit code."""
    parser = argparse.ArgumentParser(
        prog="python -m rag_hive.benchmark.planner_gap", description=__doc__
    )
    parser.add_argument("results", type=Path, help="`results.json` of `make bench`, full grid")
    parser.add_argument("runs", nargs="+", help="ids of finished runs on the same document")
    parser.add_argument("--metric", help="default: recall at the first token budget")
    args = parser.parse_args(argv)
    logging.basicConfig(level=logging.INFO, format="%(message)s", stream=sys.stdout)
    store = RunStore(get_settings().run_dir)
    try:
        report = BenchmarkReport.model_validate_json(args.results.read_bytes())
        metric = args.metric or f"recall@{report.token_budgets[0]} tokens"
        logger.info("%s, %d questions, %s", report.document_id, report.question_count, metric)
        for run_id in args.runs:
            logger.info(
                "%s", describe(run_id, planner_gap(report, _plan(store, run_id, report), metric))
            )
    except (
        FileNotFoundError,
        IncomparableError,
        UnknownMetricError,
        UnknownRunError,
        UnreadableRunError,
        ValidationError,
    ) as error:
        logger.error("%s", error)  # noqa: TRY400 -- a wrong argument needs no traceback
        return 1
    return 0


def _plan(store: RunStore, run_id: str, report: BenchmarkReport) -> list[PipelineConfig]:
    """Return the pipelines the Planner chose in a finished run.

    Raises:
        IncomparableError: If the run is unfinished, on another document or was restricted.
        UnknownRunError: If there is no such run.
        UnreadableRunError: If another version of RAG Hive saved it.
    """
    state = store.state(run_id)
    if state is None or state.plan is None:
        msg = f"run {run_id} did not finish"
    elif state.document_id != report.document_id:
        msg = f"run {run_id} is about {state.document_id}, not {report.document_id}"
    elif state.allowed is not None:
        msg = f"in run {run_id}, the Planner could only use the components chosen in the grid"
    else:
        return state.plan.configs
    raise IncomparableError(msg)


if __name__ == "__main__":
    sys.exit(main())
