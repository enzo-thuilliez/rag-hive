import asyncio
from pathlib import Path

from tests.baseline.scores import compute, drops, read_scores

TOLERANCE = 0.02
"""Less than one question out of twelve: any lost passage shows."""


def test_scores_did_not_drop(tmp_path: Path) -> None:
    lower = drops(read_scores(), asyncio.run(compute(tmp_path)), TOLERANCE)

    assert not lower, "scores dropped (see tests/baseline/scores.py):\n" + "\n".join(lower)


def test_only_drops_beyond_the_tolerance_count() -> None:
    before = {"a": {"mrr": 0.5, "recall@1": 0.5, "recall@3": 0.5}, "gone": {"mrr": 0.1}}
    after = {"a": {"mrr": 0.4, "recall@1": 0.49, "recall@3": 0.9}}

    assert drops(before, after, TOLERANCE) == ["a mrr: 0.5 -> 0.4", "gone mrr: 0.1 -> None"]
