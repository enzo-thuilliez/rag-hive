"""Parsing quality metrics: text fidelity (edit distance) and table structure (TEDS).

Both compare a parser's output to a reference transcription of the same page or table.
"""

from collections.abc import Callable
from dataclasses import dataclass
from functools import cache
from html.parser import HTMLParser

from rag_hive.evaluation.span_matching import normalize_text


def normalized_edit_distance(predicted: str, reference: str) -> float:
    """Levenshtein distance between the two texts, divided by the longer one's length.

    Texts are compared after `rag_hive.evaluation.span_matching.normalize_text`.

    Returns:
        A value in [0, 1]; 0 means identical. Two empty texts score 0.
    """
    first, second = normalize_text(predicted), normalize_text(reference)
    return _edit_distance(first, second) / max(len(first), len(second), 1)


def teds(predicted_html: str, reference_html: str, *, structure_only: bool = False) -> float:
    """Tree-Edit-Distance-based Similarity between two tables written as HTML.

    `1 - tree_edit_distance / max(node_count)`, as defined for PubTabNet (Zhong et al., 2020),
    except that header and body groups are ignored and `th` equals `td`, since few parsers tell
    them apart. Only the first table of each input is read.

    Args:
        predicted_html: The parser's table as an HTML `<table>`.
        reference_html: The reference table as an HTML `<table>`.
        structure_only: Ignore cell text and compare the row, column and span structure only
            (TEDS-S).

    Returns:
        A value in [0, 1]; 1 means identical.

    Raises:
        ValueError: If either input does not contain a `<table>` element.
    """
    predicted, reference = _parse_table(predicted_html), _parse_table(reference_html)
    distance = _tree_distance(predicted, reference, structure_only=structure_only)
    return 1 - distance / max(len(predicted), len(reference))


@dataclass(frozen=True, slots=True)
class _Node:
    """A table, row or cell, in a tree listed children first.

    Attributes:
        tag: `table`, `tr` or `td`.
        first_leaf: Position in the list of the node's leftmost leaf, itself for a leaf.
        spans: Rows and columns the cell covers.
        text: Normalized text of the cell.
    """

    tag: str
    first_leaf: int
    spans: tuple[int, int] = (1, 1)
    text: str = ""


class _TableReader(HTMLParser):
    """Collects the rows of the first `<table>`. Closing `tr` and `td` tags are optional."""

    def __init__(self) -> None:
        super().__init__()
        self.rows: list[list[tuple[tuple[int, int], list[str]]]] = []
        self.found = False
        self._depth = 0
        self._in_cell = False

    @property
    def _reading(self) -> bool:
        """Whether the parser is directly inside the first table."""
        return self._depth == 1

    def handle_starttag(self, tag: str, attrs: list[tuple[str, str | None]]) -> None:
        if tag == "table":
            self._depth += 0 if self.found and not self._depth else 1
            self.found = True
        elif self._reading and tag == "tr":
            self.rows.append([])
            self._in_cell = False
        elif self._reading and tag in ("td", "th"):
            if not self.rows:
                self.rows.append([])
            spans = dict(attrs)
            size = (_span(spans.get("rowspan")), _span(spans.get("colspan")))
            self.rows[-1].append((size, []))
            self._in_cell = True

    def handle_endtag(self, tag: str) -> None:
        if tag == "table" and self._depth:
            self._depth -= 1
        elif self._reading and tag in ("td", "th", "tr"):
            self._in_cell = False

    def handle_data(self, data: str) -> None:
        if self._depth and self._in_cell:
            self.rows[-1][-1][1].append(data)


def _span(value: str | None) -> int:
    """Read a `rowspan` or `colspan`, 1 when missing or invalid."""
    return int(value) if value and value.isdecimal() and int(value) else 1


def _parse_table(html: str) -> list[_Node]:
    """Return the first table of `html` as a tree, children before their parent."""
    reader = _TableReader()
    reader.feed(html)
    reader.close()
    if not reader.found:
        msg = "expected HTML with a <table> element"
        raise ValueError(msg)
    nodes: list[_Node] = []
    for row in reader.rows:
        start = len(nodes)
        for spans, texts in row:
            nodes.append(_Node("td", len(nodes), spans, normalize_text(" ".join(texts))))
        nodes.append(_Node("tr", start))
    nodes.append(_Node("table", 0))
    return nodes


def _tree_distance(first: list[_Node], second: list[_Node], *, structure_only: bool) -> float:
    """Return the edit distance between two trees (Zhang and Shasha, 1989).

    Adding or removing a node costs 1. Changing a cell's text costs its normalized edit
    distance, changing its spans costs 1.
    """

    @cache
    def text_cost(left: str, right: str) -> float:
        return _edit_distance(left, right) / max(len(left), len(right), 1)

    def change(left: _Node, right: _Node) -> float:
        if left.tag != right.tag or left.spans != right.spans:
            return 1
        return 0 if structure_only else text_cost(left.text, right.text)

    subtrees = [[0.0] * len(second) for _ in first]
    for i in _key_roots(first):
        for j in _key_roots(second):
            _fill_subtrees(first, second, (i, j), subtrees, change)
    return subtrees[-1][-1]


def _key_roots(nodes: list[_Node]) -> list[int]:
    """Return, in order, the last node of each group that shares its leftmost leaf."""
    return sorted({node.first_leaf: position for position, node in enumerate(nodes)}.values())


def _fill_subtrees(
    first: list[_Node],
    second: list[_Node],
    roots: tuple[int, int],
    subtrees: list[list[float]],
    change: Callable[[_Node, _Node], float],
) -> None:
    """Fill the distances of the subtrees on the leftmost paths of a pair of key roots."""
    top, left = first[roots[0]].first_leaf, second[roots[1]].first_leaf
    height, width = roots[0] - top + 2, roots[1] - left + 2
    forest = [[float(row + column) for column in range(width)] for row in range(height)]
    for row in range(1, height):
        a = first[top + row - 1]
        for column in range(1, width):
            b = second[left + column - 1]
            shortest = min(forest[row - 1][column], forest[row][column - 1]) + 1
            if a.first_leaf == top and b.first_leaf == left:
                shortest = min(shortest, forest[row - 1][column - 1] + change(a, b))
                subtrees[top + row - 1][left + column - 1] = shortest
            else:
                before = forest[a.first_leaf - top][b.first_leaf - left]
                shortest = min(shortest, before + subtrees[top + row - 1][left + column - 1])
            forest[row][column] = shortest


def _edit_distance(first: str, second: str) -> int:
    """Return the Levenshtein distance between two strings.

    Bit-parallel (Myers, 1999): two integers hold a whole column of the usual table, so a full
    page compares in milliseconds.
    """
    if not first or not second:
        return len(first) + len(second)
    places: dict[str, int] = {}
    for position, character in enumerate(first):
        places[character] = places.get(character, 0) | 1 << position
    full, last = (1 << len(first)) - 1, 1 << (len(first) - 1)
    up, down, distance = full, 0, len(first)
    for character in second:
        same = places.get(character, 0)
        vertical = same | down
        horizontal = (((same & up) + up) ^ up) | same
        rise = down | (~(horizontal | up) & full)
        fall = up & horizontal
        distance += bool(rise & last) - bool(fall & last)
        rise = (rise << 1 | 1) & full
        fall = fall << 1 & full
        up = fall | (~(vertical | rise) & full)
        down = rise & vertical
    return distance
