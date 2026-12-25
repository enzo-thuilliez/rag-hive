"""Ranks scores on one metric, and tells which differences the questions can support."""

import random
from collections.abc import Mapping, Sequence
from dataclasses import dataclass
from statistics import fmean

from rag_hive.evaluation.metrics.retrieval import QuestionScores, RetrievalScores

_RESAMPLES = 2000
_SEED = 0
"""Fixed, so the same scores always give the same report."""


class UnknownMetricError(ValueError):
    """The scores don't hold the requested metric."""


def metric_names(scores: RetrievalScores) -> list[str]:
    """Return the metrics `scores` holds, e.g. `recall@2000 tokens`, `ndcg@5`, `mrr`."""
    return [
        *(f"recall@{budget} tokens" for budget in scores.recall_at_tokens),
        *(f"{name}@{k}" for name in ("recall", "hit_rate", "ndcg") for k in scores.recall_at_k),
        "mrr",
    ]


def question_values(scores: RetrievalScores, metric: str) -> list[float]:
    """Return the value of `metric` for each question. Their mean is the config's score.

    Raises:
        UnknownMetricError: If `scores` doesn't hold that metric.
    """
    if metric not in metric_names(scores):
        msg = f"unknown metric {metric!r} (available: {', '.join(metric_names(scores))})"
        raise UnknownMetricError(msg)
    return [_value(question, metric) for question in scores.questions]


def _value(question: QuestionScores, metric: str) -> float:
    """Read one metric by name."""
    if metric == "mrr":
        return question.reciprocal_rank
    name, _, cut_off = metric.removesuffix(" tokens").partition("@")
    if metric.endswith(" tokens"):
        return question.recall_at_tokens[int(cut_off)]
    by_name = {
        "recall": question.recall_at_k,
        "hit_rate": question.hit_rate_at_k,
        "ndcg": question.ndcg_at_k,
    }
    return by_name[name][int(cut_off)]


def is_tied(best: Sequence[float], other: Sequence[float]) -> bool:
    """Return whether the questions asked cannot separate two configs.

    Paired bootstrap: questions are drawn again and again with replacement, and the mean
    difference is computed each time. The configs are tied when its 95% interval includes zero.

    Args:
        best: Scores of the first config, one per question.
        other: Scores of the other config, for the same questions in the same order.

    Raises:
        ValueError: If the two don't have the same, non-zero, number of questions.
    """
    return is_tied_over([best], [other])


def is_tied_over(best: Sequence[Sequence[float]], other: Sequence[Sequence[float]]) -> bool:
    """Return whether the questions about several documents cannot separate two configs.

    As `is_tied`, with questions drawn within each document. The difference is the mean of the
    documents' mean differences, so each document weighs the same (ADR-015).

    Args:
        best: Scores of the first config: for each document, one per question.
        other: Scores of the other config, for the same documents and questions, in the same order.

    Raises:
        ValueError: If the two don't have the same, non-zero, numbers of questions.
    """
    sizes, others = [len(scores) for scores in best], [len(scores) for scores in other]
    if not sizes or 0 in sizes or sizes != others:
        msg = f"comparing configs needs the same questions, got {sizes} and {others}"
        raise ValueError(msg)
    differences = [
        [a - b for a, b in zip(first, second, strict=True)]
        for first, second in zip(best, other, strict=True)
    ]
    generator = random.Random(_SEED)  # noqa: S311 -- statistics, not security
    means = sorted(
        fmean(fmean(generator.choices(document, k=len(document))) for document in differences)
        for _ in range(_RESAMPLES)
    )
    margin = _RESAMPLES // 40
    return means[margin] <= 0 <= means[-margin - 1]


@dataclass(frozen=True, slots=True)
class Standing:
    """One config's place in a ranking.

    Attributes:
        config_id: The config.
        rank: 1 for the best.
        score: Mean of its values, None if it has none.
        tied_with_best: The questions asked cannot separate it from the first one.
    """

    config_id: str
    rank: int
    score: float | None
    tied_with_best: bool


def rank_configs(values: Mapping[str, Sequence[float]]) -> list[Standing]:
    """Rank configs by the mean of their values, best first.

    Args:
        values: Scores by config id, one per question, for the same questions in the same order.
            Configs without any come last, in the order given.
    """
    scored = {config_id: scores for config_id, scores in values.items() if scores}
    ordered = sorted(scored, key=lambda config_id: -fmean(scored[config_id]))
    unscored = [config_id for config_id in values if config_id not in scored]
    return [
        Standing(
            config_id=config_id,
            rank=rank,
            score=fmean(scored[config_id]) if config_id in scored else None,
            tied_with_best=rank > 1
            and config_id in scored
            and is_tied(scored[ordered[0]], scored[config_id]),
        )
        for rank, config_id in enumerate([*ordered, *unscored], start=1)
    ]
