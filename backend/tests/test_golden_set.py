from pathlib import Path

import pytest
import yaml
from pydantic import ValidationError

from rag_hive.config import get_settings
from rag_hive.evaluation.golden import load_golden_set

DOCUMENT = "msci-gimi-methodology"


def question(**overrides: object) -> dict[str, object]:
    fields: dict[str, object] = {
        "id": "first",
        "document_id": DOCUMENT,
        "question": "What is it?",
        "answer": "It is this.",
        "type": "factual",
        "difficulty": "easy",
        "expected_passages": [{"page": 3, "text": "it is this"}],
    }
    return fields | overrides


def write(directory: Path, content: object, name: str = DOCUMENT) -> Path:
    path = directory / f"{name}.yaml"
    path.write_text(yaml.safe_dump(content), encoding="utf-8")
    return path


def test_questions_are_returned_in_file_order(tmp_path: Path) -> None:
    path = write(tmp_path, [question(id="zebra"), question(id="ant")])

    questions = load_golden_set(path)

    assert [item.id for item in questions] == ["zebra", "ant"]
    assert questions[0].expected_passages[0].page == 3


@pytest.mark.parametrize(
    ("content", "message"),
    [
        ([question(), question()], "question 'first' appears twice"),
        ([question(document_id="nowhere")], "'nowhere', which is not in the corpus manifest"),
        ([question(document_id="ecb-economic-bulletin-2026-06")], "belongs in another file"),
        ([], "non-empty list"),
        ({"questions": []}, "non-empty list"),
    ],
)
def test_inconsistent_file_is_rejected(tmp_path: Path, content: object, message: str) -> None:
    path = write(tmp_path, content)

    with pytest.raises(ValueError, match=message) as raised:
        load_golden_set(path)

    assert str(path) in str(raised.value)


@pytest.mark.parametrize(
    ("item", "label"),
    [
        (question(id="bad-page", expected_passages=[{"page": 0, "text": "x"}]), "bad-page"),
        (question(id="no-passage", expected_passages=[]), "no-passage"),
        ("just text", "number 2"),
    ],
)
def test_invalid_question_is_named_in_the_error(tmp_path: Path, item: object, label: str) -> None:
    path = write(tmp_path, [question(), item])

    with pytest.raises(ValidationError) as raised:
        load_golden_set(path)

    assert raised.value.__notes__ == [f"in {path}, question {label}"]


def test_missing_file_is_reported(tmp_path: Path) -> None:
    with pytest.raises(FileNotFoundError):
        load_golden_set(tmp_path / "missing.yaml")


def test_every_committed_golden_set_loads() -> None:
    for path in get_settings().golden_dir.glob("*.yaml"):
        assert load_golden_set(path)


def test_every_draft_loads_and_says_it_is_a_draft() -> None:
    for path in (get_settings().golden_dir / "drafts").glob("*.yaml"):
        assert load_golden_set(path)
        assert path.read_text(encoding="utf-8").startswith("# DRAFT")
