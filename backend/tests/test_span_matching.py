import pytest

from rag_hive.core.models import Chunk
from rag_hive.evaluation.golden import ExpectedPassage
from rag_hive.evaluation.span_matching import match_spans, normalize_text

FEE = "the minimum free float requirement is fifteen percent"


def chunk(text: str, page: int = 5, page_end: int | None = None) -> Chunk:
    return Chunk(id="c", text=text, page=page, page_end=page_end, element_type="text", parser="p")


LONG = f"{FEE} of the shares in issue, rounded up to the nearest five percent band each quarter"


def covered(*chunks: Chunk, passages: tuple[str, ...] = (FEE,), page: int = 5) -> list[list[int]]:
    expected = [ExpectedPassage(page=page, text=text) for text in passages]
    return [sorted(indices) for indices in match_spans(chunks, expected).covered]


@pytest.mark.parametrize(
    ("raw", "normalized"),
    [
        ("  Free \n Float ", "free float"),
        ("require-\nment", "requirement"),
        ("require\u00adment", "requirement"),
        ("\ufb01nancial", "financial"),
        ("\u201cA\u201d \u2013 it\u2019s", '"a" - it\'s'),
        ("| Fund | Fee |\n| --- | :---: |\n| A | 0.2% |", "fund fee a 0.2%"),
        ("<table><tr><td>A</td><td class='x'>1 < 2</td></tr></table>", "a 1 < 2"),
        ("2019-2020", "2019-2020"),
    ],
)
def test_normalize_text(raw: str, normalized: str) -> None:
    assert normalize_text(raw) == normalized


@pytest.mark.parametrize(
    ("chunks", "expected"),
    [
        pytest.param([chunk(f"Before. {FEE.upper()} After.")], [[0]], id="exact"),
        pytest.param([chunk("the minimum free float")], [[0]], id="half"),
        pytest.param([chunk("the minimum free")], [[]], id="too little"),
        pytest.param([chunk("nothing in common")], [[]], id="no match"),
        pytest.param([chunk("percent fifteen is requirement float free")], [[]], id="wrong order"),
        pytest.param([chunk(FEE, page=6)], [[0]], id="next page"),
        pytest.param([chunk(FEE, page=7)], [[]], id="too far"),
        pytest.param([chunk(FEE, page=2, page_end=4)], [[0]], id="long chunk ending nearby"),
        pytest.param([chunk(FEE), chunk("percent"), chunk(FEE)], [[0], [], [0]], id="repeated"),
        pytest.param([], [], id="nothing retrieved"),
    ],
)
def test_coverage(chunks: list[Chunk], expected: list[list[int]]) -> None:
    assert covered(*chunks) == expected


def test_passage_split_between_two_chunks_is_covered_by_the_second() -> None:
    words = LONG.split()
    halves = [chunk(" ".join(words[:10])), chunk(" ".join(words[10:18]))]

    assert covered(*halves, passages=(LONG,)) == [[], [0]]
    assert covered(halves[1], passages=(LONG,)) == [[]]


def test_table_markup_does_not_break_a_match() -> None:
    assert covered(chunk("| Entry fee | None |\n| Exit fee | 1% |"), passages=("Exit fee 1%",)) == [
        [0]
    ]


def test_one_chunk_can_cover_several_passages() -> None:
    assert covered(chunk("alpha beta gamma delta"), passages=("alpha beta", "gamma delta")) == [
        [0, 1]
    ]


def test_match_reports_the_passage_count_and_chunk_lengths() -> None:
    match = match_spans([chunk("| a | b |"), chunk("c")], [])

    assert (match.expected_count, match.chunk_tokens) == (0, (2, 1))


@pytest.mark.parametrize(
    ("options", "message"),
    [
        ({"min_coverage": 0}, "min_coverage"),
        ({"min_coverage": 1.1}, "min_coverage"),
        ({"page_tolerance": -1}, "page_tolerance"),
    ],
)
def test_invalid_options_are_rejected(options: dict[str, int], message: str) -> None:
    with pytest.raises(ValueError, match=message):
        match_spans([], [], **options)


def test_words_scattered_in_the_right_order_are_not_a_match() -> None:
    filler = " x y z ".join(FEE.split())

    assert covered(chunk(filler)) == [[]]


def test_a_few_wrong_words_do_not_break_a_match() -> None:
    assert covered(chunk("the minimum fr3e float requirement 12 is percent")) == [[0]]


def test_common_words_from_several_chunks_do_not_add_up() -> None:
    assert covered(chunk("the minimum"), chunk("requirement is"), chunk("fifteen percent")) == [
        [],
        [],
        [],
    ]


ROWS = [
    ["boston", "1,234", "56.78", "9,012"],
    ["new york", "3,456", "78.91", "2,345"],
    ["chicago", "6,789", "12.34", "5,678"],
]
BY_ROWS = " ".join(" ".join(row) for row in ROWS)
BY_COLUMNS = " ".join(" ".join(column) for column in zip(*ROWS, strict=True))


def test_a_table_matches_whether_read_by_rows_or_by_columns() -> None:
    assert covered(chunk(BY_COLUMNS), passages=(BY_ROWS,)) == [[0]]
    assert covered(chunk(BY_ROWS), passages=(BY_COLUMNS,)) == [[0]]
    assert covered(chunk(BY_ROWS), passages=(BY_ROWS,)) == [[0]]


def test_a_table_split_between_two_chunks_is_covered_by_the_second() -> None:
    first, second = "9,012 1,234 5,678 6,789 3,456", "56.78 12.34 2,345 78.91"
    assert covered(chunk(first), chunk(second), passages=(BY_ROWS,)) == [[], [0]]


@pytest.mark.parametrize(
    "text",
    [
        pytest.param("9,012 1,234 5,678 6,789 3,456", id="too few of its numbers"),
        pytest.param("4,321 87.65 2,109 6,543 19.87 5,432 9,876 43.21", id="another table"),
        pytest.param(BY_COLUMNS.replace(",", "x"), id="codes, not numbers"),
    ],
)
def test_other_numbers_do_not_make_a_table_match(text: str) -> None:
    assert covered(chunk(text), passages=(BY_ROWS,)) == [[]]


def test_years_and_round_numbers_do_not_identify_a_table() -> None:
    axis = "2024 2025 200 400 600 800 1,000 1,200"
    backwards = " ".join(reversed(axis.split()))
    assert covered(chunk(backwards), passages=(axis,)) == [[]]


def test_numbers_in_a_sentence_still_need_their_words() -> None:
    text = (
        f"{LONG} from 1,234 to 5,678 and from 9,012 to 3,456 depending on the index and its rules"
    )
    assert covered(chunk("3,456 9,012 5,678 1,234"), passages=(text,)) == [[]]
