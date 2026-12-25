"""Page chunker: one chunk per page, as page-image retrievers need (ADR-012)."""

from itertools import groupby

from rag_hive.chunkers._words import build_chunk, split_words
from rag_hive.chunkers.base import Chunker, chunker_registry
from rag_hive.core.models import Chunk, ParsedDocument


@chunker_registry.register
class PageChunker(Chunker):
    """One chunk per page, however long. Pages without text give none.

    Keeps a page's context together, but each result uses up a lot of a token budget.
    """

    name = "page"

    async def chunk(self, document: ParsedDocument) -> list[Chunk]:
        """Split `document` by page. See `Chunker.chunk`."""
        elements = sorted(document.elements, key=lambda element: element.page)
        pages = [
            split_words(list(group)) for _, group in groupby(elements, key=lambda item: item.page)
        ]
        filled = [words for words in pages if words]
        return [
            build_chunk(f"c{number}", words, document.parser)
            for number, words in enumerate(filled, start=1)
        ]
