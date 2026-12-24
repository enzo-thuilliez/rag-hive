"""Header chunker: one chunk per section, each carrying the headings it sits under."""

from collections.abc import Iterator
from typing import TYPE_CHECKING

from rag_hive.chunkers._words import SizedChunkerConfig, build_chunk, split_words, windows
from rag_hive.chunkers.base import Chunker, chunker_registry
from rag_hive.core.models import Chunk, DocumentElement, ParsedDocument

if TYPE_CHECKING:
    from pydantic import JsonValue


@chunker_registry.register
class MarkdownHeaderChunker(Chunker):
    """Splits at headings, and cuts sections longer than `size` into overlapping windows.

    A chunk's text starts with its heading path (`Fees > Entry fees`), also kept in the
    `heading_path` metadata. `size` and `overlap` count the section's own words, not the path.
    A heading without a level counts as a top-level one.

    It needs a parser that finds headings. Without any, it cuts the same windows as `fixed`.
    """

    name = "markdown-header"
    config_model = SizedChunkerConfig
    config: SizedChunkerConfig

    async def chunk(self, document: ParsedDocument) -> list[Chunk]:
        """Split `document` into sections. See `Chunker.chunk`."""
        chunks: list[Chunk] = []
        for path, elements in _sections(document.elements):
            title = " > ".join(path)
            for run in windows(split_words(elements), self.config.size, self.config.overlap):
                chunk = build_chunk(f"c{len(chunks) + 1}", run, document.parser)
                if path:
                    # A heading with nothing under it is the section's only element.
                    alone = elements[0].element_type == "heading"
                    metadata: dict[str, JsonValue] = {"heading_path": [*path]}
                    text = title if alone else f"{title}\n{chunk.text}"
                    chunk = chunk.model_copy(update={"text": text, "metadata": metadata})
                chunks.append(chunk)
        return chunks


def _sections(
    elements: list[DocumentElement],
) -> Iterator[tuple[tuple[str, ...], list[DocumentElement]]]:
    """Yield each section's heading path and the elements under it.

    A heading followed by a deeper one has no section of its own, since the deeper path names
    it. Any other heading with nothing under it is yielded as its own section.
    """
    path: list[tuple[int, str]] = []
    heading: DocumentElement | None = None
    body: list[DocumentElement] = []
    for element in elements:
        if element.element_type != "heading":
            body.append(element)
            continue
        level = element.level or 1
        if body:
            yield tuple(title for _, title in path), body
        elif heading and level <= (heading.level or 1):
            yield tuple(title for _, title in path), [heading]
        path = [parent for parent in path if parent[0] < level]
        path.append((level, " ".join(element.text.split())))
        heading, body = element, []
    if body or heading:
        yield tuple(title for _, title in path), body or [heading] if heading else body
