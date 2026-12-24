"""pypdf parser: the plain text of each page. The baseline every other parser has to beat."""

import asyncio
from collections.abc import Sequence
from pathlib import Path

from pypdf import PdfReader

from rag_hive.core.models import DocumentElement, ParsedDocument
from rag_hive.parsers._pages import select_pages
from rag_hive.parsers.base import Parser, parser_registry


@parser_registry.register
class PypdfParser(Parser):
    """One text element per page that has a text layer.

    pypdf gives no layout, so elements have no bounding box, and tables and headings come out as
    ordinary text.
    """

    name = "pypdf"

    async def parse(self, path: Path, pages: Sequence[int] | None = None) -> ParsedDocument:
        """Parse the file in a worker thread. See `Parser.parse`.

        Raises:
            FileNotFoundError: If `path` does not exist.
            ValueError: If `pages` names a page the file does not have.
            pypdf.errors.PyPdfError: If the file is not a PDF pypdf can read.
        """
        return await asyncio.to_thread(self._parse, path, pages)

    def _parse(self, path: Path, pages: Sequence[int] | None) -> ParsedDocument:
        with PdfReader(path) as reader:
            page_count = len(reader.pages)
            texts = {
                page: reader.pages[page - 1].extract_text().strip()
                for page in select_pages(pages, page_count)
            }
        return ParsedDocument(
            source_path=path,
            parser=self.name,
            elements=[
                DocumentElement(text=text, page=page, element_type="text")
                for page, text in texts.items()
                if text
            ],
            metadata={"page_count": page_count},
        )
