"""Recursive chunker: cuts between paragraphs if it can, then sentences, then words."""

import re
from collections.abc import Iterator, Sequence

from rag_hive.chunkers._words import SizedChunkerConfig, Word, build_chunk, split_words
from rag_hive.chunkers.base import Chunker, chunker_registry
from rag_hive.core.models import Chunk, ParsedDocument

_BLANK_LINE = re.compile(r"\n\s*\n")
_SENTENCE_END = re.compile(r"[.!?…][\"'”’»)\]]*$")  # noqa: RUF001
_SENTENCE_START = re.compile(r"^[\"'“‘«(\[]*[A-ZÀ-ÖØ-Þ0-9]")  # noqa: RUF001


@chunker_registry.register
class RecursiveChunker(Chunker):
    """Fills each chunk up to `size`, then ends it at the best boundary inside it.

    A chunk ends after the last whole paragraph that fits, or the last whole sentence if no
    paragraph does, or after `size` words. An element of the document, or a blank line inside
    one, starts a new paragraph.
    """

    name = "recursive"
    config_model = SizedChunkerConfig
    config: SizedChunkerConfig

    async def chunk(self, document: ParsedDocument) -> list[Chunk]:
        """Split `document` at its natural boundaries. See `Chunker.chunk`."""
        words = split_words(document.elements)
        return [
            build_chunk(f"c{number}", run, document.parser)
            for number, run in enumerate(self._runs(words), start=1)
        ]

    def _runs(self, words: Sequence[Word]) -> Iterator[Sequence[Word]]:
        """Yield the words of each chunk, starting with the overlap."""
        start = 0
        while start < len(words):
            first = max(start - self.config.overlap, 0)
            limit = first + self.config.size
            end = len(words) if limit >= len(words) else _best_cut(words, start, limit)
            yield words[first:end]
            start = end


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
