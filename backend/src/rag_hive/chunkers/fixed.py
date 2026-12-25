"""Fixed-size chunker: windows of a set number of words, wherever they fall."""

from rag_hive.chunkers._words import SizedChunkerConfig, build_chunk, split_words, windows
from rag_hive.chunkers.base import Chunker, chunker_registry
from rag_hive.core.models import Chunk, ParsedDocument


@chunker_registry.register
class FixedChunker(Chunker):
    """Overlapping windows over the whole document. Ignores sentences, tables and headings."""

    name = "fixed"
    config_model = SizedChunkerConfig
    config: SizedChunkerConfig

    async def chunk(self, document: ParsedDocument) -> list[Chunk]:
        """Split `document` into windows. See `Chunker.chunk`."""
        words = split_words(document.elements)
        runs = windows(words, self.config.size, self.config.overlap)
        return [
            build_chunk(f"c{number}", run, document.parser)
            for number, run in enumerate(runs, start=1)
        ]
