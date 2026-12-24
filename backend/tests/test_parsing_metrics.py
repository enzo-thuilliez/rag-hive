import random

import pytest

from rag_hive.evaluation.metrics.parsing import _edit_distance, normalized_edit_distance, teds

TABLE = "<table><tr><td>Fund</td><td>Fee</td></tr><tr><td>A</td><td>0.2%</td></tr></table>"


@pytest.mark.parametrize(
    ("predicted", "reference", "expected"),
    [
        ("", "", 0),
        ("same text", "Same\n text", 0),
        ("", "abcd", 1),
        ("abcd", "", 1),
        ("abcd", "abxd", 0.25),
        ("abcd", "abcde", 0.2),
        ("kitten", "sitting", 3 / 7),
    ],
)
def test_normalized_edit_distance(predicted: str, reference: str, expected: float) -> None:
    assert normalized_edit_distance(predicted, reference) == pytest.approx(expected)


def test_edit_distance_matches_the_textbook_one() -> None:
    generator = random.Random(3)  # noqa: S311 -- test data
    for _ in range(300):
        first = "".join(generator.choices("abc", k=generator.randint(0, 10)))
        second = "".join(generator.choices("abc", k=generator.randint(0, 10)))
        row = list(range(len(second) + 1))
        for i, a in enumerate(first, start=1):
            above, row = row, [i]
            for j, b in enumerate(second, start=1):
                row.append(min(above[j] + 1, row[-1] + 1, above[j - 1] + (a != b)))

        assert _edit_distance(first, second) == row[-1]


def test_identical_tables_score_one() -> None:
    assert teds(TABLE, TABLE) == 1
    assert teds("<table></table>", "<table></table>") == 1


@pytest.mark.parametrize(
    ("predicted", "score", "structure_score"),
    [
        pytest.param(TABLE.replace("0.2%", "0.3%"), 1 - 0.25 / 7, 1, id="one character"),
        pytest.param(TABLE.replace("Fund", ""), 1 - 1 / 7, 1, id="one empty cell"),
        pytest.param(TABLE.replace("<td>0.2%</td>", ""), 1 - 1 / 7, 1 - 1 / 7, id="missing cell"),
        pytest.param(
            TABLE.replace("<td>A", "<td colspan='2'>A"), 1 - 1 / 7, 1 - 1 / 7, id="wrong span"
        ),
        pytest.param(
            TABLE.replace("<tr><td>A</td><td>0.2%</td></tr>", ""), 4 / 7, 4 / 7, id="missing row"
        ),
        pytest.param("<table></table>", 1 / 7, 1 / 7, id="empty table"),
    ],
)
def test_each_error_costs_its_share(predicted: str, score: float, structure_score: float) -> None:
    assert teds(predicted, TABLE) == pytest.approx(score)
    assert teds(TABLE, predicted) == pytest.approx(score)
    assert teds(predicted, TABLE, structure_only=True) == pytest.approx(structure_score)


def test_markup_that_does_not_change_the_table_is_ignored() -> None:
    other = (
        "<p>Before</p><table class='x'><thead><tr><th><b>Fund</b><th>Fee</thead>"
        "<tbody><tr><td>A<td>0.2%</tbody></table><table><tr><td>Second</td></tr></table>"
    )

    assert teds(other, TABLE) == 1


def test_input_without_a_table_is_rejected() -> None:
    with pytest.raises(ValueError, match="<table>"):
        teds("Fund | Fee", TABLE)
