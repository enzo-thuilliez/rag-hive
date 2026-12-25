"""How much golden questions reuse the words of their passages."""

from pathlib import Path

import pytest
import yaml

from rag_hive.config import Settings
from rag_hive.evaluation.golden import ExpectedPassage, GoldenQuestion
from rag_hive.evaluation.overlap import describe_overlap, main, word_overlap

DOC = "ecb-economic-bulletin-2026-06"
PASSAGE = "Oil prices rose by 18% over the review period."


def question(text: str, *passages: str) -> GoldenQuestion:
    return GoldenQuestion(
        id="q",
        document_id=DOC,
        question=text,
        answer="18%",
        type="factual" if passages else "unanswerable",
        difficulty="easy",
        expected_passages=[ExpectedPassage(page=1, text=passage) for passage in passages],
    )


@pytest.mark.parametrize(
    ("text", "overlap"),
    [
        ("How much did OIL prices rise?", 2 / 3),
        ("By how much did crude get dearer?", 0),
        ("Oil, oil and oil: prices?", 1),
        ("How much?", None),
    ],
)
def test_share_of_the_words_that_are_in_the_passage(text: str, overlap: float | None) -> None:
    assert word_overlap(question(text, PASSAGE)) == overlap


def test_every_passage_counts() -> None:
    assert word_overlap(question("Oil or gas?", PASSAGE, "Gas prices fell.")) == 1
    assert word_overlap(question("Oil or gas?")) is None


def test_reports_golden_sets_and_drafts(tmp_path: Path) -> None:
    (tmp_path / "drafts").mkdir()
    copied, reworded = question("Oil prices?", PASSAGE), question("Dearer crude?", PASSAGE)
    items = [copied, reworded.model_copy(update={"id": "r"})]
    for folder, kept in ((tmp_path, items[1:]), (tmp_path / "drafts", items)):
        text = yaml.safe_dump([item.model_dump(mode="json") for item in kept])
        (folder / f"{DOC}.yaml").write_text(text, encoding="utf-8")

    assert describe_overlap(Settings(golden_dir=tmp_path), 0.6) == [
        f"{DOC}: 0% over 1 questions",
        f"drafts/{DOC}: 50% over 2 questions",
        "  100% q: Oil prices?",
    ]


def test_command_reads_the_repository() -> None:
    assert main([]) == 0
