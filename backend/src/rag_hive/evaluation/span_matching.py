"""Match retrieved chunks to a question's expected passages, independently of the chunker.

Chunk ids change with every chunker, so relevance cannot be labelled per chunk. Instead the
golden set stores verbatim spans (`ExpectedPassage`), and a chunk counts as covering a span when
it contains enough of the span's normalized tokens on a nearby page. Every chunker is then scored
against the same labels.
"""

import re
import unicodedata
from collections.abc import Sequence
from dataclasses import dataclass

from rag_hive.core.models import Chunk
from rag_hive.evaluation.golden import ExpectedPassage

_HYPHENATED = re.compile(r"(?<=\w)[-\u2010\u00ad][ \t]*\n\s*(?=\w)")
_TABLE_TAG = re.compile(r"</?(?:table|thead|tbody|tfoot|tr|th|td|caption|colgroup|col|br)\b[^>]*>")
_TABLE_RULE = re.compile(r"(?<!\S):?-{3,}:?(?!\S)")
_SHORTEST_MATCH = 4
"""Fewest tokens a chunk contributes, so common words don't add up to a passage."""
_PUNCTUATION = str.maketrans(
    {
        **dict.fromkeys("\u2018\u2019\u201a\u201b", "'"),
        **dict.fromkeys("\u201c\u201d\u201e\u201f\u00ab\u00bb", '"'),
        **dict.fromkeys("\u2010\u2011\u2012\u2013\u2014\u2015\u2212", "-"),
        "\u00ad": "",
        "|": " ",
    }
)


@dataclass(frozen=True, slots=True)
class SpanMatch:
    """Which expected passages each retrieved chunk covers, in rank order.

    Attributes:
        expected_count: Number of expected passages of the question.
        covered: `covered[i]` holds the indices (into the expected passages) covered by the
            chunk at rank `i + 1`. Empty when the chunk covers none.
        chunk_tokens: `chunk_tokens[i]` is the length of the chunk at rank `i + 1`, in
            normalized tokens. Lets metrics compare chunkers at an equal amount of text.
    """

    expected_count: int
    covered: tuple[frozenset[int], ...]
    chunk_tokens: tuple[int, ...]


def normalize_text(text: str) -> str:
    """Normalize text for span comparison.

    Applies Unicode NFKC, lowercases, rejoins words hyphenated across line breaks, unifies
    quotes and dashes, drops table markup (HTML tags, Markdown pipes and rules), and collapses
    whitespace, so differences between parsers' text extraction do not count as mismatches.
    The normalized tokens of a text are the words of the result, split on spaces.
    """
    text = unicodedata.normalize("NFKC", text).lower()
    text = _HYPHENATED.sub("", text)
    text = _TABLE_TAG.sub(" ", text).translate(_PUNCTUATION)
    return " ".join(_TABLE_RULE.sub(" ", text).split())


def match_spans(
    chunks: Sequence[Chunk],
    expected: Sequence[ExpectedPassage],
    *,
    min_coverage: float = 0.5,
    page_tolerance: int = 1,
) -> SpanMatch:
    """Decide which expected passages each retrieved chunk covers.

    A chunk contributes to a passage when the passage's page is within `page_tolerance` of the
    pages the chunk spans. What it contributes is their best local alignment, in normalized
    tokens: the words must appear in the same order and close together, with more matches than
    differences, so a parser's noise does not break the match but scattered common words don't
    make one. Fewer than 4 tokens count only if they are enough to cover the passage.

    A passage is covered at the first rank where the contributions of the chunks retrieved so
    far, merged, reach `min_coverage` of its tokens, and by each later chunk that reaches it
    alone. So a passage split across two chunks counts once both are retrieved.

    Args:
        chunks: Retrieved chunks, best first.
        expected: The question's expected passages.
        min_coverage: Fraction of a passage's tokens, in (0, 1], needed to cover it.
        page_tolerance: How many pages a passage may be before or after the chunk's pages.

    Returns:
        The coverage of each chunk, in the order of `chunks`.

    Raises:
        ValueError: If `min_coverage` is not in (0, 1] or `page_tolerance` is negative.
    """
    if not 0 < min_coverage <= 1:
        msg = f"min_coverage must be in (0, 1], got {min_coverage}"
        raise ValueError(msg)
    if page_tolerance < 0:
        msg = f"page_tolerance cannot be negative, got {page_tolerance}"
        raise ValueError(msg)

    chunk_tokens = [normalize_text(chunk.text).split() for chunk in chunks]
    covered: list[set[int]] = [set() for _ in chunks]
    for index, passage in enumerate(expected):
        wanted = normalize_text(passage.text).split()
        needed = min_coverage * len(wanted)
        found: set[int] = set()
        done = not wanted
        for rank, chunk in enumerate(chunks):
            first, last = chunk.page - page_tolerance, chunk.last_page + page_tolerance
            if not wanted or not first <= passage.page <= last:
                continue
            matched = align_tokens(wanted, chunk_tokens[rank])
            if len(matched) < min(_SHORTEST_MATCH, needed):
                continue
            found |= matched
            if len(matched) >= needed or (not done and len(found) >= needed):
                covered[rank].add(index)
                done = True
    return SpanMatch(
        expected_count=len(expected),
        covered=tuple(frozenset(indices) for indices in covered),
        chunk_tokens=tuple(len(tokens) for tokens in chunk_tokens),
    )


def align_tokens(wanted: Sequence[str], tokens: Sequence[str]) -> set[int]:
    """Return the positions in `wanted` matched by its best local alignment with `tokens`.

    Smith-Waterman: a matching token scores 1, a different, missing or extra one costs 1. The
    best-scoring stretch can hold some noise, but not words scattered across the chunk.
    """
    if not set(wanted) & set(tokens):
        return set()
    row = [0] * (len(wanted) + 1)
    rows = [row]
    best, end = 0, (0, 0)
    for down, token in enumerate(tokens, start=1):
        above, row = row, [0]
        for across, word in enumerate(wanted, start=1):
            step = above[across - 1] + (1 if word == token else -1)
            score = max(step, above[across] - 1, row[across - 1] - 1, 0)
            row.append(score)
            if score > best:
                best, end = score, (down, across)
        rows.append(row)

    matched: set[int] = set()
    down, across = end
    while score := rows[down][across]:
        same = wanted[across - 1] == tokens[down - 1]
        if score == rows[down - 1][across - 1] + (1 if same else -1):
            down, across = down - 1, across - 1
            if same:
                matched.add(across)
        elif score == rows[down - 1][across] - 1:
            down -= 1
        else:
            across -= 1
    return matched
