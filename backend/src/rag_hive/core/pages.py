"""Opens the pages of a PDF with PDFium and draws them as images."""

import io
from collections.abc import Iterator
from contextlib import contextmanager
from pathlib import Path
from threading import Lock

import pypdfium2  # type: ignore[import-untyped]  # no type information; wrapped below

PAGE_IMAGE_SCALE = 2
"""Pixels per PDF point in `render_page`, so the dashboard can place boxes on the image."""

_pdfium = Lock()
"""PDFium must not be called from two threads at once."""


class UnknownPageError(LookupError):
    """The document has no such page."""


def render_page(path: Path, number: int) -> bytes:
    """Return a page as a PNG image, at `PAGE_IMAGE_SCALE` pixels per point. Blocking.

    Raises:
        UnknownPageError: If the document has no page `number` (1-based).
    """
    with open_page(path, number) as page:
        image = page.render(scale=PAGE_IMAGE_SCALE).to_pil()
    output = io.BytesIO()
    image.save(output, format="PNG")
    return output.getvalue()


@contextmanager
def open_page(path: Path, number: int) -> Iterator[pypdfium2.PdfPage]:
    """Open one page, alone in PDFium. Blocking.

    Raises:
        UnknownPageError: If the document has no page `number` (1-based).
    """
    with _pdfium:
        document = pypdfium2.PdfDocument(path)
        try:
            if not 1 <= number <= len(document):
                msg = f"{path.name} has {len(document)} pages, not {number}"
                raise UnknownPageError(msg)
            page = document[number - 1]
            try:
                yield page
            finally:
                page.close()
        finally:
            document.close()
