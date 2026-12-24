"""Retrieval metrics over `SpanMatch` results: recall, hit rate, MRR and nDCG.

Recall at a token budget is the metric to rank on. At a fixed k, a chunker with larger chunks
retrieves more text and so covers more passages; a budget gives every chunker the same amount.

Every per-question metric takes the `SpanMatch` of one question and returns a value in [0, 1].
Unanswerable questions have no expected passage, so these metrics are undefined for them: the
functions raise `ValueError` and the Judge scores those questions separately.
"""

import math
from collections.abc import Mapping, Sequence
from statistics import fmean

from pydantic import Field

from rag_hive.core.data import DataModel
from rag_hive.evaluation.span_matching import SpanMatch


class QuestionScores(DataModel):
    """Retrieval metrics of one answerable question, kept so configs can be compared in pairs."""

    question_id: str
    recall_at_tokens: dict[int, float] = Field(description="By token budget.")
    recall_at_k: dict[int, float]
    hit_rate_at_k: dict[int, float]
    ndcg_at_k: dict[int, float]
    reciprocal_rank: float = Field(ge=0, le=1)


class RetrievalScores(DataModel):
    """Retrieval metrics of one pipeline config, averaged over the answerable questions."""

    question_count: int = Field(ge=0, description="Answerable questions averaged over.")
    questions: list[QuestionScores] = Field(description="What the averages are made of.")
    recall_at_tokens: dict[int, float] = Field(description="By token budget.")
    recall_at_k: dict[int, float]
    hit_rate_at_k: dict[int, float]
    ndcg_at_k: dict[int, float]
    mrr: float = Field(ge=0, le=1)


def recall_at_tokens(match: SpanMatch, budget: int) -> float:
    """Fraction of the expected passages covered within the first `budget` retrieved tokens.

    Chunks are taken in rank order while they fit entirely; the first one that does not fit
    ends the list. The best chunk always counts, even when it is longer than the budget.

    Raises:
        ValueError: If `budget < 1` or the question has no expected passage.
    """
    _check(match, budget, "budget")
    used, kept = 0, 0
    for tokens in match.chunk_tokens:
        used += tokens
        if kept and used > budget:
            break
        kept += 1
    return len(_covered(match, kept)) / match.expected_count


def recall_at_k(match: SpanMatch, k: int) -> float:
    """Fraction of the expected passages covered by at least one of the top `k` chunks.

    Raises:
        ValueError: If `k < 1` or the question has no expected passage.
    """
    _check(match, k)
    return len(_covered(match, k)) / match.expected_count


def hit_rate_at_k(match: SpanMatch, k: int) -> float:
    """1.0 if any of the top `k` chunks covers an expected passage, else 0.0.

    Averaged over questions, this is the hit rate.

    Raises:
        ValueError: If `k < 1` or the question has no expected passage.
    """
    _check(match, k)
    return 1.0 if _covered(match, k) else 0.0


def reciprocal_rank(match: SpanMatch) -> float:
    """1 / rank of the first chunk that covers an expected passage, or 0.0 if none does.

    Raises:
        ValueError: If the question has no expected passage.
    """
    _check(match)
    ranks = (rank for rank, covered in enumerate(match.covered, start=1) if covered)
    return 1 / next(ranks, math.inf)


def mean_reciprocal_rank(matches: Sequence[SpanMatch]) -> float:
    """Mean of `reciprocal_rank` over questions (MRR).

    Raises:
        ValueError: If `matches` is empty or a question has no expected passage.
    """
    if not matches:
        msg = "cannot average over no question"
        raise ValueError(msg)
    return fmean(reciprocal_rank(match) for match in matches)


def ndcg_at_k(match: SpanMatch, k: int) -> float:
    """Normalized discounted cumulative gain of the top `k` chunks, with one gain per passage.

    Each passage gains 1, discounted at the rank that first covers it, so near-duplicate chunks
    are not rewarded twice. The ideal covers one new passage per rank, for
    `min(k, expected_count)` ranks. A chunk covering several passages can beat that ideal, so
    the result is capped at 1.

    Raises:
        ValueError: If `k < 1` or the question has no expected passage.
    """
    _check(match, k)
    gain, seen = 0.0, frozenset[int]()
    for rank, covered in enumerate(match.covered[:k], start=1):
        gain += len(covered - seen) / math.log2(rank + 1)
        seen |= covered
    ideal = sum(1 / math.log2(rank + 1) for rank in range(1, min(k, match.expected_count) + 1))
    return min(gain / ideal, 1.0)


def score_retrieval(
    matches: Mapping[str, SpanMatch], ks: Sequence[int], token_budgets: Sequence[int]
) -> RetrievalScores:
    """Compute every metric per question and on average, at each `k` and token budget.

    Args:
        matches: The match of each answerable question, by question id.
        ks: Cut-offs of the @k metrics.
        token_budgets: Budgets of `recall_at_tokens`.

    Raises:
        ValueError: If `matches`, `ks` or `token_budgets` is empty, or a question has no
            expected passage.
    """
    if not (matches and ks and token_budgets):
        msg = "scoring needs at least one question, one k and one token budget"
        raise ValueError(msg)
    questions = [
        QuestionScores(
            question_id=question_id,
            recall_at_tokens={budget: recall_at_tokens(match, budget) for budget in token_budgets},
            recall_at_k={k: recall_at_k(match, k) for k in ks},
            hit_rate_at_k={k: hit_rate_at_k(match, k) for k in ks},
            ndcg_at_k={k: ndcg_at_k(match, k) for k in ks},
            reciprocal_rank=reciprocal_rank(match),
        )
        for question_id, match in matches.items()
    ]
    return RetrievalScores(
        question_count=len(questions),
        questions=questions,
        recall_at_tokens=_averages([question.recall_at_tokens for question in questions]),
        recall_at_k=_averages([question.recall_at_k for question in questions]),
        hit_rate_at_k=_averages([question.hit_rate_at_k for question in questions]),
        ndcg_at_k=_averages([question.ndcg_at_k for question in questions]),
        mrr=mean_reciprocal_rank(list(matches.values())),
    )


def _check(match: SpanMatch, cut_off: int = 1, name: str = "k") -> None:
    """Reject cut-offs below 1 and questions these metrics are undefined for."""
    if cut_off < 1:
        msg = f"{name} must be at least 1, got {cut_off}"
        raise ValueError(msg)
    if match.expected_count < 1:
        msg = "retrieval metrics need a question with an expected passage"
        raise ValueError(msg)


def _covered(match: SpanMatch, count: int) -> frozenset[int]:
    """Return the passages covered by the first `count` chunks."""
    return frozenset[int]().union(*match.covered[:count])


def _averages(scores: Sequence[dict[int, float]]) -> dict[int, float]:
    """Average each cut-off over the questions."""
    return {cut_off: fmean(score[cut_off] for score in scores) for cut_off in scores[0]}
