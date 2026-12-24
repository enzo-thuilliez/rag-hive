import math

import pytest

from rag_hive.evaluation.metrics.retrieval import (
    hit_rate_at_k,
    mean_reciprocal_rank,
    ndcg_at_k,
    recall_at_k,
    recall_at_tokens,
    reciprocal_rank,
    score_retrieval,
)
from rag_hive.evaluation.span_matching import SpanMatch


def match(expected: int, *covered: set[int], tokens: int = 100) -> SpanMatch:
    return SpanMatch(
        expected_count=expected,
        covered=tuple(frozenset(indices) for indices in covered),
        chunk_tokens=(tokens,) * len(covered),
    )


# Two passages: the first is found at rank 2 and again at rank 3, the second at rank 4.
TWO = match(2, set(), {0}, {0}, {1})
MISSED = match(1, set(), set())


@pytest.mark.parametrize(("k", "expected"), [(1, 0), (2, 0.5), (3, 0.5), (4, 1), (50, 1)])
def test_recall_counts_each_passage_once(k: int, expected: float) -> None:
    assert recall_at_k(TWO, k) == expected


@pytest.mark.parametrize(("k", "expected"), [(1, 0), (2, 1), (50, 1)])
def test_hit_rate_needs_one_passage(k: int, expected: float) -> None:
    assert hit_rate_at_k(TWO, k) == expected


def test_reciprocal_rank_uses_the_first_hit() -> None:
    assert reciprocal_rank(TWO) == 0.5
    assert mean_reciprocal_rank([TWO, MISSED]) == 0.25


def test_ndcg_rewards_each_passage_at_the_rank_that_finds_it() -> None:
    ideal = 1 + 1 / math.log2(3)

    assert ndcg_at_k(TWO, 4) == pytest.approx((1 / math.log2(3) + 1 / math.log2(5)) / ideal)
    assert ndcg_at_k(match(2, {0}, {1}), 2) == 1
    assert ndcg_at_k(match(2, {0}), 1) == 1


def test_ndcg_of_one_chunk_covering_everything_is_one() -> None:
    assert ndcg_at_k(match(2, {0, 1}), 5) == 1


@pytest.mark.parametrize(
    ("budget", "expected"), [(1, 0), (199, 0), (200, 0.5), (399, 0.5), (400, 1)]
)
def test_recall_at_tokens_keeps_whole_chunks_that_fit(budget: int, expected: float) -> None:
    assert recall_at_tokens(TWO, budget) == expected


def test_first_chunk_counts_even_when_longer_than_the_budget() -> None:
    assert recall_at_tokens(match(1, {0}, tokens=900), 100) == 1


def test_nothing_retrieved_scores_zero() -> None:
    empty = match(1)

    assert recall_at_tokens(empty, 10) == recall_at_k(empty, 5) == ndcg_at_k(empty, 5) == 0
    assert hit_rate_at_k(empty, 5) == reciprocal_rank(empty) == 0


def test_scores_are_kept_per_question_and_averaged() -> None:
    scores = score_retrieval({"found": TWO, "missed": MISSED}, ks=[1, 4], token_budgets=[200])

    assert scores.question_count == 2
    assert [question.question_id for question in scores.questions] == ["found", "missed"]
    assert scores.questions[0].recall_at_k == {1: 0, 4: 1}
    assert scores.recall_at_k == {1: 0, 4: 0.5}
    assert scores.hit_rate_at_k == {1: 0, 4: 0.5}
    assert scores.recall_at_tokens == {200: 0.25}
    assert scores.mrr == 0.25


def test_undefined_cases_are_rejected() -> None:
    with pytest.raises(ValueError, match="k must be at least 1"):
        recall_at_k(TWO, 0)
    with pytest.raises(ValueError, match="budget must be at least 1"):
        recall_at_tokens(TWO, 0)
    with pytest.raises(ValueError, match="expected passage"):
        reciprocal_rank(match(0, set()))
    with pytest.raises(ValueError, match="no question"):
        mean_reciprocal_rank([])
    with pytest.raises(ValueError, match="at least one question"):
        score_retrieval({"q": TWO}, ks=[], token_budgets=[1])
