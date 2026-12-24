"""Pages of a PDF for the dashboard: their image, and where a passage sits on them."""

import io
from collections.abc import Iterator
from contextlib import contextmanager
from pathlib import Path
from threading import Lock

import pypdfium2  # type: ignore[import-untyped]  # no type information; wrapped below
import pypdfium2.raw as pdfium  # type: ignore[import-untyped]  # same

from rag_hive.core.models import BoundingBox
from rag_hive.evaluation.span_matching import align_tokens, normalize_text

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
    with _open_page(path, number) as page:
        image = page.render(scale=PAGE_IMAGE_SCALE).to_pil()
    output = io.BytesIO()
    image.save(output, format="PNG")
    return output.getvalue()


def locate_passage(path: Path, number: int, text: str) -> list[BoundingBox]:
    """Return the lines of a page that hold a passage. Blocking.

    The passage is aligned with the page's text layer the way the metrics align it with chunks.

    Args:
        path: The PDF.
        number: 1-based page number.
        text: The passage.

    Returns:
        One box per line, or an empty list if the passage is not in the page's text: a scan, a
        rotated page, or text that reads differently.

    Raises:
        UnknownPageError: If the document has no page `number`.
    """
    with _open_page(path, number) as page:
        if page.get_rotation() != 0:
            return []
        words = _words(page)
    matched = align_tokens([word for word, _ in words], normalize_text(text).split())
    if not matched:
        return []
    return _lines([box for _, box in words[min(matched) : max(matched) + 1]])


@contextmanager
def _open_page(path: Path, number: int) -> Iterator[pypdfium2.PdfPage]:
    """Open one page, alone in PDFium."""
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


def _words(page: pypdfium2.PdfPage) -> list[tuple[str, BoundingBox]]:
    """Return the normalized words of a page's text layer with their boxes."""
    left, _, _, top = page.get_bbox()
    text_page = page.get_textpage()
    words: list[tuple[str, BoundingBox]] = []
    letters: list[str] = []
    box: BoundingBox | None = None
    count = text_page.count_chars()
    try:
        for index in range(count + 1):
            code = pdfium.FPDFText_GetUnicode(text_page, index) if index < count else 0
            letter = chr(code)
            if code and not letter.isspace():
                x0, y0, x1, y1 = text_page.get_charbox(index, loose=True)
                letters.append(letter)
                box = _union(box, BoundingBox(x0=x0 - left, y0=top - y1, x1=x1 - left, y1=top - y0))
                continue
            if box is not None and (word := normalize_text("".join(letters))):
                words.append((word, box))
            letters, box = [], None
    finally:
        text_page.close()
    return words


def _lines(boxes: list[BoundingBox]) -> list[BoundingBox]:
    """Join consecutive boxes that sit on the same line."""
    lines: list[BoundingBox] = []
    for box in boxes:
        last = lines[-1] if lines else None
        if last and box.x0 >= last.x0 and last.y0 < (box.y0 + box.y1) / 2 < last.y1:
            lines[-1] = _union(last, box)
        else:
            lines.append(box)
    return lines


def _union(first: BoundingBox | None, second: BoundingBox) -> BoundingBox:
    """Return the smallest box around both."""
    if first is None:
        return second
    return BoundingBox(
        x0=min(first.x0, second.x0),
        y0=min(first.y0, second.y0),
        x1=max(first.x1, second.x1),
        y1=max(first.y1, second.y1),
    )
