"""Shared by the parsers: which pages to read."""

from collections.abc import Sequence


def select_pages(pages: Sequence[int] | None, page_count: int) -> Sequence[int]:
    """Return the 1-based pages to read: `pages`, or every page when None.

    Raises:
        ValueError: If a page is not in the file.
    """
    if pages is None:
        return range(1, page_count + 1)
    missing = [page for page in pages if not 1 <= page <= page_count]
    if missing:
        msg = f"page {missing[0]} is not in the file, which has {page_count}"
        raise ValueError(msg)
    return pages
