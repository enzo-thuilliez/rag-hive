"""`make overlap`: how much golden questions reuse the words of their passages.

BM25 ranks chunks by the words they share with the question, so a question that copies its passage
favours it over retrievers that compare meanings. Covers the golden sets of `Settings.golden_dir`
and the drafts in its `drafts/` folder.

Only exact words count, as for BM25: `price` and `prices` are different.
"""

import argparse
import logging
import re
import sys
from collections.abc import Sequence
from statistics import fmean

from rag_hive.config import Settings, get_settings
from rag_hive.evaluation.golden import GoldenQuestion, load_golden_set

logger = logging.getLogger("rag_hive.overlap")

_WORD = re.compile(r"\w+(?:[.,]\d+)*")

_COMMON_WORDS = frozenset(
    [
        "a",
        "after",
        "an",
        "and",
        "are",
        "as",
        "at",
        "be",
        "been",
        "before",
        "between",
        "by",
        "can",
        "did",
        "do",
        "does",
        "each",
        "for",
        "from",
        "had",
        "has",
        "have",
        "how",
        "if",
        "in",
        "into",
        "is",
        "it",
        "its",
        "many",
        "more",
        "much",
        "no",
        "not",
        "of",
        "on",
        "or",
        "over",
        "per",
        "than",
        "that",
        "the",
        "their",
        "there",
        "these",
        "they",
        "this",
        "those",
        "to",
        "under",
        "was",
        "were",
        "what",
        "when",
        "where",
        "which",
        "while",
        "who",
        "why",
        "will",
        "with",
        "would",
    ]
)
"""English words that say nothing about the subject. Golden sets are in English."""


def word_overlap(question: GoldenQuestion) -> float | None:
    """Return the share of the question's words that are in its passages, from 0 to 1.

    None for a question without a passage, or made of common words only.
    """
    asked = _words(question.question)
    if not asked or not question.expected_passages:
        return None
    found = set().union(*(_words(passage.text) for passage in question.expected_passages))
    return len(asked & found) / len(asked)


def _words(text: str) -> set[str]:
    """Return the distinct words of a text, without the common ones."""
    return set(_WORD.findall(text.lower())) - _COMMON_WORDS


def describe_overlap(settings: Settings, listed: float | None = None) -> list[str]:
    """Return one line per golden set, then those of its questions that overlap most.

    Args:
        settings: Where the golden sets are.
        listed: Smallest overlap of the questions to list. None: list none.
    """
    lines = []
    for path in sorted(
        [
            *settings.golden_dir.glob("*.yaml"),
            *(settings.golden_dir / "drafts").glob("*.yaml"),
        ]
    ):
        overlaps = [
            (overlap, question)
            for question in load_golden_set(path)
            if (overlap := word_overlap(question)) is not None
        ]
        if not overlaps:
            continue
        name = path.relative_to(settings.golden_dir).with_suffix("").as_posix()
        mean = fmean(overlap for overlap, _ in overlaps)
        lines.append(f"{name}: {mean:.0%} over {len(overlaps)} questions")
        if listed is not None:
            lines += [
                f"  {overlap:.0%} {question.id}: {question.question}"
                for overlap, question in sorted(overlaps, key=lambda item: -item[0])
                if overlap >= listed
            ]
    return lines


def main(argv: Sequence[str] | None = None) -> int:
    """Print the overlap of every golden set. Returns the process exit code."""
    parser = argparse.ArgumentParser(prog="python -m rag_hive.evaluation.overlap")
    parser.add_argument(
        "--list",
        type=float,
        metavar="SHARE",
        help="also list questions from this overlap, e.g. 0.6",
    )
    args = parser.parse_args(argv)
    logging.basicConfig(level=logging.INFO, format="%(message)s", stream=sys.stdout)
    settings = get_settings()
    lines = describe_overlap(settings, args.list)
    logger.info("%s", "\n".join(lines) or f"No golden set in {settings.golden_dir}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
