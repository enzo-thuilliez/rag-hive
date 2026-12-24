"""Match retrieved chunks to a question's expected passages, independently of the chunker.

Chunk ids change with every chunker, so relevance cannot be labelled per chunk. Instead the
golden set stores verbatim spans (`ExpectedPassage`), and a chunk counts as covering a span when
it contains enough of the span's normalized tokens on a nearby page. Every chunker is then scored
against the same labels.
"""

from collections.abc import Sequence
from dataclasses import dataclass

from rag_hive.core.models import Chunk
from rag_hive.evaluation.golden import ExpectedPassage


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
    raise NotImplementedError


def match_spans(
    chunks: Sequence[Chunk],
    expected: Sequence[ExpectedPassage],
    *,
    min_coverage: float = 0.5,
    page_tolerance: int = 1,
) -> SpanMatch:
    """Decide which expected passages each retrieved chunk covers.

    A chunk contributes to a passage when the passage's page is within `page_tolerance` of the
    pages the chunk spans. What it contributes is the longest common subsequence of their
    normalized tokens: words must appear in the same order, but a parser's noise or table markup
    between them does not break the match.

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
    raise NotImplementedError
