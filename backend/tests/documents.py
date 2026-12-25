"""Hand-built documents and PDFs for tests, so CI needs no corpus file."""

from collections.abc import Sequence
from pathlib import Path

from rag_hive.core.models import BoundingBox, DocumentElement, ElementType, ParsedDocument

PAGE_HEIGHT = 400


def element(
    text: str,
    page: int = 1,
    kind: ElementType = "text",
    level: int | None = None,
    bbox: BoundingBox | None = None,
) -> DocumentElement:
    return DocumentElement(text=text, page=page, element_type=kind, level=level, bbox=bbox)


def document(*elements: DocumentElement) -> ParsedDocument:
    return ParsedDocument(source_path=Path("doc.pdf"), parser="fake", elements=list(elements))


def text_at(x: float, top: float, text: str, size: int = 12) -> str:
    """Drawing instructions for a line of text whose baseline is `top` points from the top."""
    return f"BT /F1 {size} Tf {x} {PAGE_HEIGHT - top} Td ({text}) Tj ET"


def line(x0: float, top0: float, x1: float, top1: float) -> str:
    """Drawing instructions for a straight line."""
    return f"{x0} {PAGE_HEIGHT - top0} m {x1} {PAGE_HEIGHT - top1} l S"


def page_object(content_number: int) -> str:
    """A page drawn by the object `content_number`, with Helvetica as `F1`."""
    size = f"/MediaBox [0 0 300 {PAGE_HEIGHT}]"
    fonts = "/Resources << /Font << /F1 3 0 R >> >>"
    return f"<< /Type /Page /Parent 2 0 R {size} {fonts} /Contents {content_number} 0 R >>"


def write_pdf(path: Path, pages: Sequence[Sequence[str]]) -> Path:
    """Write a PDF of 300 x 400 pt pages, each a list of drawing instructions."""
    kids = " ".join(f"{4 + 2 * index} 0 R" for index in range(len(pages)))
    objects = [
        "<< /Type /Catalog /Pages 2 0 R >>",
        f"<< /Type /Pages /Kids [{kids}] /Count {len(pages)} >>",
        "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>",
    ]
    for index, instructions in enumerate(pages):
        content = "\n".join(instructions)
        objects += [
            page_object(5 + 2 * index),
            f"<< /Length {len(content)} >>\nstream\n{content}\nendstream",
        ]
    body, offsets = "%PDF-1.4\n", []
    for number, item in enumerate(objects, start=1):
        offsets.append(len(body))
        body += f"{number} 0 obj\n{item}\nendobj\n"
    table = "".join(f"{offset:010} 00000 n \n" for offset in offsets)
    size = len(objects) + 1
    path.write_text(
        f"{body}xref\n0 {size}\n0000000000 65535 f \n{table}"
        f"trailer\n<< /Size {size} /Root 1 0 R >>\nstartxref\n{len(body)}\n%%EOF\n",
        encoding="latin-1",
    )
    return path
