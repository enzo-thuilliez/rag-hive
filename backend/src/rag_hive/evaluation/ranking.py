"""Ranks scores on one metric, and tells which differences the questions can support."""

import random
from collections.abc import Sequence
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
    if not best or len(best) != len(other):
        msg = f"comparing configs needs the same questions, got {len(best)} and {len(other)}"
        raise ValueError(msg)
    differences = [a - b for a, b in zip(best, other, strict=True)]
    generator = random.Random(_SEED)  # noqa: S311 -- statistics, not security
    means = sorted(
        fmean(generator.choices(differences, k=len(differences))) for _ in range(_RESAMPLES)
    )
    margin = _RESAMPLES // 40
    return means[margin] <= 0 <= means[-margin - 1]
