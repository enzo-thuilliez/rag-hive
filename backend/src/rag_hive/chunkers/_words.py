"""Shared by the chunkers: cut a document into words and build chunks from runs of them.

Sizes count whitespace-separated words, not a model's tokens, so chunks don't depend on the
embedder. That is close to the unit of the token budgets in `rag_hive.evaluation`.
"""

import re
from collections import Counter
from collections.abc import Iterator, Sequence
from dataclasses import dataclass
from itertools import groupby, pairwise
from typing import Self

from pydantic import Field, JsonValue, model_validator

from rag_hive.chunkers.base import ChunkerConfig
from rag_hive.core.models import BoundingBox, Chunk, DocumentElement

_BLANK_LINE = re.compile(r"\n\s*\n")
_SENTENCE_END = re.compile(r"[.!?…][\"'”’»)\]]*$")  # noqa: RUF001
_SENTENCE_START = re.compile(r"^[\"'“‘«(\[]*[A-ZÀ-ÖØ-Þ0-9]")  # noqa: RUF001


class SizedChunkerConfig(ChunkerConfig):
    """Options of the chunkers that cut windows of a given size."""

    size: int = Field(default=256, ge=1, description="Longest chunk, in words.")
    overlap: int = Field(default=32, ge=0, description="Words repeated from the previous chunk.")

    @model_validator(mode="after")
    def _check_overlap(self) -> Self:
        """Each chunk must bring at least one new word."""
        if self.overlap >= self.size:
            msg = f"overlap ({self.overlap}) must be smaller than size ({self.size})"
            raise ValueError(msg)
        return self


@dataclass(frozen=True, slots=True)
class Word:
    """A word and its place in the element it comes from."""

    element: DocumentElement
    element_index: int
    start: int
    end: int

    @property
    def text(self) -> str:
        """The word itself."""
        return self.element.text[self.start : self.end]


def split_words(elements: Sequence[DocumentElement]) -> list[Word]:
    """Return every word of `elements`, in order."""
    return [
        Word(element, index, match.start(), match.end())
        for index, element in enumerate(elements)
        for match in re.finditer(r"\S+", element.text)
    ]


def windows(words: Sequence[Word], size: int, overlap: int) -> Iterator[Sequence[Word]]:
    """Cut `words` into runs of `size`, each repeating the last `overlap` words of the previous."""
    for start in range(0, max(len(words) - overlap, min(len(words), 1)), size - overlap):
        yield words[start : start + size]


def natural_runs(words: Sequence[Word], size: int, overlap: int) -> Iterator[Sequence[Word]]:
    """Cut `words` into runs of at most `size`, each ending at the best boundary inside it.

    A run ends after the last whole paragraph that fits, or the last whole sentence if no
    paragraph does, or after `size` words. Each starts with the last `overlap` words of the
    previous one.
    """
    start = 0
    while start < len(words):
        first = max(start - overlap, 0)
        limit = first + size
        end = len(words) if limit >= len(words) else _best_cut(words, start, limit)
        yield words[first:end]
        start = end


def sentence_starts(words: Sequence[Word]) -> list[int]:
    """Return where each sentence begins. A new paragraph also starts a sentence."""
    return [
        index
        for index, word in enumerate(words)
        if index == 0
        or _starts_paragraph(words[index - 1], word)
        or _starts_sentence(words[index - 1], word)
    ]


def section_chunks(
    words: Sequence[Word], cuts: Sequence[int], config: SizedChunkerConfig, parser: str
) -> list[Chunk]:
    """Build the chunks of sections found by meaning, cutting those longer than `size`.

    Args:
        words: The words of the document.
        cuts: Where each section after the first begins, in order.
        config: Longest chunk, and the words repeated between two chunks of the same section.
        parser: Registry name of the parser the words come from.
    """
    bounds = pairwise([0, *cuts, len(words)])
    runs = [
        run
        for start, end in bounds
        for run in natural_runs(words[start:end], config.size, config.overlap)
    ]
    return [build_chunk(f"c{number}", run, parser) for number, run in enumerate(runs, start=1)]


def _best_cut(words: Sequence[Word], start: int, limit: int) -> int:
    """Return where to end a chunk whose new words begin at `start`, at most at `limit`."""
    for is_boundary in (_starts_paragraph, _starts_sentence):
        for cut in range(limit, start, -1):
            if is_boundary(words[cut - 1], words[cut]):
                return cut
    return limit


def _starts_paragraph(previous: Word, word: Word) -> bool:
    """Whether `word` is the first of a paragraph."""
    if word.element_index != previous.element_index:
        return True
    return _BLANK_LINE.search(word.element.text, previous.end, word.start) is not None


def _starts_sentence(previous: Word, word: Word) -> bool:
    """Whether `word` looks like the first of a sentence."""
    return bool(_SENTENCE_END.search(previous.text) and _SENTENCE_START.match(word.text))


def join_words(words: Sequence[Word]) -> str:
    """Return the source text of a run of words, with a line break between elements."""
    parts: list[str] = []
    for _, group in groupby(words, key=lambda word: word.element_index):
        run = list(group)
        parts.append(run[0].element.text[run[0].start : run[-1].end])
    return "\n".join(parts)


def build_chunk(  # noqa: PLR0913 -- the optional ones are keyword-only chunk fields
    chunk_id: str,
    words: Sequence[Word],
    parser: str,
    *,
    text: str | None = None,
    parent_id: str | None = None,
    metadata: dict[str, JsonValue] | None = None,
) -> Chunk:
    """Build a chunk from a non-empty run of words, with the provenance of their elements.

    The element type is the one most of the words come from. The bounding box covers the
    chunk's elements on its first page, and is None unless all of them have one.

    Args:
        chunk_id: Id of the chunk, unique within the document.
        words: The words of the chunk.
        parser: Registry name of the parser the words come from.
        text: Text of the chunk, when it is more than the words themselves.
        parent_id: Id of the enclosing chunk.
        metadata: Extra data to keep with the chunk.
    """
    elements = list({word.element_index: word.element for word in words}.values())
    page = elements[0].page
    types = Counter(word.element.element_type for word in words)
    return Chunk(
        id=chunk_id,
        text=join_words(words) if text is None else text,
        page=page,
        page_end=max(element.page for element in elements),
        element_type=types.most_common(1)[0][0],
        parent_id=parent_id,
        bbox=_union([element.bbox for element in elements if element.page == page]),
        parser=parser,
        metadata=metadata or {},
    )


def _union(boxes: Sequence[BoundingBox | None]) -> BoundingBox | None:
    """Return the smallest box around `boxes`, or None if one is missing."""
    known = [box for box in boxes if box is not None]
    if not known or len(known) < len(boxes):
        return None
    return BoundingBox(
        x0=min(box.x0 for box in known),
        y0=min(box.y0 for box in known),
        x1=max(box.x1 for box in known),
        y1=max(box.y1 for box in known),
    )
