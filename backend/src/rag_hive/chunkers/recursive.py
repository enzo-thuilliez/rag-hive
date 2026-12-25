"""Recursive chunker: cuts between paragraphs if it can, then sentences, then words."""

from rag_hive.chunkers._words import SizedChunkerConfig, build_chunk, natural_runs, split_words
from rag_hive.chunkers.base import Chunker, chunker_registry
from rag_hive.core.models import Chunk, ParsedDocument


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
        runs = natural_runs(words, self.config.size, self.config.overlap)
        return [
            build_chunk(f"c{number}", run, document.parser)
            for number, run in enumerate(runs, start=1)
        ]
