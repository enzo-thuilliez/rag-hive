"""Retrieval metrics over `SpanMatch` results: recall, hit rate, MRR and nDCG.

Recall at a token budget is the metric to rank on. At a fixed k, a chunker with larger chunks
retrieves more text and so covers more passages; a budget gives every chunker the same amount.

Every per-question metric takes the `SpanMatch` of one question and returns a value in [0, 1].
Unanswerable questions have no expected passage, so these metrics are undefined for them: the
functions raise `ValueError` and the Judge scores those questions separately.
"""

from collections.abc import Mapping, Sequence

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
    raise NotImplementedError


def recall_at_k(match: SpanMatch, k: int) -> float:
    """Fraction of the expected passages covered by at least one of the top `k` chunks.

    Raises:
        ValueError: If `k < 1` or the question has no expected passage.
    """
    raise NotImplementedError


def hit_rate_at_k(match: SpanMatch, k: int) -> float:
    """1.0 if any of the top `k` chunks covers an expected passage, else 0.0.

    Averaged over questions, this is the hit rate.

    Raises:
        ValueError: If `k < 1` or the question has no expected passage.
    """
    raise NotImplementedError


def reciprocal_rank(match: SpanMatch) -> float:
    """1 / rank of the first chunk that covers an expected passage, or 0.0 if none does.

    Raises:
        ValueError: If the question has no expected passage.
    """
    raise NotImplementedError


def mean_reciprocal_rank(matches: Sequence[SpanMatch]) -> float:
    """Mean of `reciprocal_rank` over questions (MRR).

    Raises:
        ValueError: If `matches` is empty or a question has no expected passage.
    """
    raise NotImplementedError


def ndcg_at_k(match: SpanMatch, k: int) -> float:
    """Normalized discounted cumulative gain of the top `k` chunks, with one gain per passage.

    Each passage gains 1, discounted at the rank that first covers it, so near-duplicate chunks
    are not rewarded twice. The ideal covers one new passage per rank, for
    `min(k, expected_count)` ranks. A chunk covering several passages can beat that ideal, so
    the result is capped at 1.

    Raises:
        ValueError: If `k < 1` or the question has no expected passage.
    """
    raise NotImplementedError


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
    raise NotImplementedError
