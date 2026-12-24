"""Layout measurements for the Profiler: what a few pages of a PDF look like, without an LLM."""

from collections import defaultdict
from collections.abc import Sequence
from dataclasses import dataclass
from pathlib import Path
from statistics import median
from typing import Any

import pdfplumber
from pdfplumber.page import Page

from rag_hive.corpus.models import DocumentProperties

_SAMPLE = 8
"""Pages measured, spread over the document. Pages with vector charts take seconds each."""
_SCAN_COVERAGE = 0.8
"""Share of a page its images cover when the page is a scan."""
_FIGURE_COVERAGE = 0.05
"""Smallest share of a page for an image to be a figure rather than an icon."""
_FIGURE_CURVES = 50
"""Curves on a page that make a vector chart rather than a logo."""
_MATH_SHARE = 0.01
_MATH_FONTS = ("CMMI", "CMSY", "CMEX", "MSAM", "MSBM", "MATH")
_ALIGNED_ROWS = 0.4
"""Share of a page's lines split by the same gap, for a table without rules or for columns."""


@dataclass(frozen=True, slots=True)
class Layout:
    """What was measured on the sampled pages.

    Attributes:
        page_count: Pages the benchmark reads.
        chars_per_page: Mean characters of the text layer, on the sampled pages.
        properties: The flags of the corpus manifest.
        sample: Start of the text, to recognize its language. Empty without a text layer.
        sampled_pages: The pages measured.
    """

    page_count: int
    chars_per_page: float
    properties: DocumentProperties
    sample: str
    sampled_pages: list[int]


@dataclass(frozen=True, slots=True)
class _PageLayout:
    text: str
    image_share: float
    curves: int
    math_share: float
    ruled_table: bool
    aligned_rows: float


def measure_layout(path: Path, pages: Sequence[int] | None = None) -> Layout:
    """Measure up to 8 pages of the PDF at `path`. Blocking.

    Args:
        path: The PDF.
        pages: 1-based pages the benchmark reads, or None for the whole file.
    """
    with pdfplumber.open(path) as pdf:
        numbers = list(pages) if pages is not None else list(range(1, len(pdf.pages) + 1))
        sampled = _spread(numbers)
        layouts = []
        for number in sampled:
            page = pdf.pages[number - 1]
            layouts.append(_measure(page))
            page.close()
    return Layout(
        page_count=len(numbers),
        chars_per_page=sum(len(layout.text) for layout in layouts) / len(layouts),
        properties=_properties(layouts),
        sample=" ".join(" ".join(layout.text for layout in layouts).split())[:3000],
        sampled_pages=sampled,
    )


def _spread(pages: Sequence[int]) -> list[int]:
    """Pick at most `_SAMPLE` pages at regular intervals, first and last included."""
    if len(pages) <= _SAMPLE:
        return list(pages)
    return [pages[round(i * (len(pages) - 1) / (_SAMPLE - 1))] for i in range(_SAMPLE)]


def _properties(layouts: Sequence[_PageLayout]) -> DocumentProperties:
    """Turn the page measurements into flags."""
    scanned = median(layout.image_share for layout in layouts) >= _SCAN_COVERAGE
    aligned = sum(layout.aligned_rows >= _ALIGNED_ROWS for layout in layouts)
    # The same gap on most pages is the space between two columns; on a few, a table.
    multi_column = aligned > len(layouts) / 2
    return DocumentProperties(
        tables=any(layout.ruled_table for layout in layouts) or (aligned > 0 and not multi_column),
        images=scanned
        or any(
            layout.image_share >= _FIGURE_COVERAGE or layout.curves >= _FIGURE_CURVES
            for layout in layouts
        ),
        multi_column=multi_column,
        scanned=scanned,
        formulas=any(layout.math_share >= _MATH_SHARE for layout in layouts),
    )


def _measure(page: Page) -> _PageLayout:
    """Measure one page."""
    fonts = [str(char["fontname"]).upper() for char in page.chars]
    math_chars = sum(any(name in font for name in _MATH_FONTS) for font in fonts)
    straight = page.filter(lambda item: item.get("object_type") != "curve")
    return _PageLayout(
        text=page.extract_text(),
        image_share=sum(_visible_area(image, page) for image in page.images)
        / (page.width * page.height),
        curves=len(page.curves),
        math_share=math_chars / max(len(fonts), 1),
        ruled_table=any(_is_filled(table) for table in straight.extract_tables()),
        aligned_rows=_aligned_rows(page),
    )


def _visible_area(item: dict[str, Any], page: Page) -> float:  # pdfplumber's objects are untyped
    """Return the area of an object that is on the page."""
    width = min(item["x1"], page.width) - max(item["x0"], 0)
    height = min(item["bottom"], page.height) - max(item["top"], 0)
    return float(max(width, 0) * max(height, 0))


def _is_filled(table: Sequence[Sequence[str | None]]) -> bool:
    """Tell a table from a frame: at least two rows with two filled cells."""
    return sum(sum(bool(cell) for cell in row) >= 2 for row in table) >= 2  # noqa: PLR2004


def _aligned_rows(page: Page) -> float:
    """Return the share of lines that the same vertical gap, near the middle, cuts in two."""
    lines: defaultdict[int, list[tuple[float, float]]] = defaultdict(list)
    for word in page.extract_words():
        lines[round(word["bottom"] / 3)].append((word["x0"], word["x1"]))
    if not lines:
        return 0
    cuts = [page.width * percent / 100 for percent in range(40, 61, 2)]
    return max(sum(_is_cut(words, x) for words in lines.values()) for x in cuts) / len(lines)


def _is_cut(words: Sequence[tuple[float, float]], x: float) -> bool:
    """Return whether a line has at least 3 words on each side of a gap at `x`."""
    left = [end for _, end in words if end <= x]
    right = [start for start, _ in words if start >= x]
    widest_space, fewest_words = 8, 3
    return (
        len(left) + len(right) == len(words)
        and min(len(left), len(right)) >= fewest_words
        and min(right) - max(left) > widest_space
    )
