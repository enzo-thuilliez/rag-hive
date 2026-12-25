"""Reviewing draft questions through the API: the files say what was decided."""

from pathlib import Path

import pytest
import yaml
from fastapi.testclient import TestClient

from rag_hive.config import Settings, get_settings
from rag_hive.evaluation import decisions
from rag_hive.evaluation.golden import load_golden_set
from tests.documents import text_at, write_pdf

DOC = "ecb-economic-bulletin-2026-06"
URL = f"/api/reviews/{DOC}"
LINES = [" ".join(f"word{n}{letter}" for letter in "abcdefgh") for n in range(6)]


def draft(name: str, **changes: object) -> dict[str, object]:
    return {
        "id": name,
        "document_id": DOC,
        "question": f"What is {name}?",
        "answer": "A word.",
        "type": "factual",
        "difficulty": "easy",
        "expected_passages": [{"page": 1, "text": "\n".join(LINES[1:3])}],
    } | changes


def edit(decision: str, **changes: object) -> dict[str, object]:
    return {
        "decision": decision,
        "question": "What is it?",
        "answer": "A word.",
        "type": "factual",
        "difficulty": "easy",
        "passages": [{"page": 1, "text": LINES[1]}],
    } | changes


@pytest.fixture
def golden(tmp_path: Path, client: TestClient) -> Path:
    folder = tmp_path / "golden"
    (folder / "drafts").mkdir(parents=True)
    write(folder / "drafts", draft("one"), draft("two"))
    page = [text_at(10, 20 + 20 * n, line, size=7) for n, line in enumerate(LINES)]
    write_pdf(tmp_path / f"{DOC}.pdf", [page])
    settings = Settings(golden_dir=folder, corpus_raw_dir=tmp_path, upload_dir=tmp_path / "up")
    client.app.dependency_overrides[get_settings] = lambda: settings  # type: ignore[attr-defined]
    return folder


def write(folder: Path, *questions: dict[str, object]) -> None:
    text = "# DRAFT\n" + yaml.safe_dump(list(questions), sort_keys=False)
    (folder / f"{DOC}.yaml").write_text(text, encoding="utf-8")


def ids(folder: Path) -> list[str]:
    path = folder / f"{DOC}.yaml"
    return [question.id for question in load_golden_set(path)] if path.is_file() else []


def test_lists_the_documents_that_have_questions(client: TestClient, golden: Path) -> None:
    client.put(f"{URL}/questions/one", json=edit("accepted"))
    [document] = client.get("/api/reviews").json()["documents"]
    assert document["id"] == DOC
    assert document["ready"] is True
    assert (document["undecided"], document["accepted"], document["rejected"]) == (1, 1, 0)
    assert ids(golden) == ["one"]


def test_an_accepted_question_moves_to_the_golden_set_as_edited(
    client: TestClient, golden: Path
) -> None:
    response = client.put(f"{URL}/questions/one", json=edit("accepted", answer=" Better. "))
    assert response.status_code == 200
    assert response.json()["answer"] == "Better."
    [accepted] = load_golden_set(golden / f"{DOC}.yaml")
    assert (accepted.id, accepted.answer) == ("one", "Better.")
    assert ids(golden / "drafts") == ["two"]
    assert (golden / "drafts" / f"{DOC}.yaml").read_text(encoding="utf-8").startswith("# DRAFT\n")
    listed = client.get(URL).json()["questions"]
    assert [(item["id"], item["decision"]) for item in listed] == [
        ("two", "undecided"),
        ("one", "accepted"),
    ]


def test_a_decision_can_be_undone(client: TestClient, golden: Path) -> None:
    for name in ("one", "two"):
        client.put(f"{URL}/questions/{name}", json=edit("rejected"))
    assert ids(golden) == ids(golden / "drafts") == []
    assert ids(golden / "rejected") == ["one", "two"]

    client.put(f"{URL}/questions/one", json=edit("undecided"))
    client.put(f"{URL}/questions/two", json=edit("undecided"))
    assert ids(golden / "drafts") == ["two", "one"]
    assert not (golden / "rejected" / f"{DOC}.yaml").exists()


def test_an_edit_saved_without_deciding_keeps_its_place(client: TestClient, golden: Path) -> None:
    client.put(f"{URL}/questions/two", json=edit("undecided", question="Edited?"))
    questions = load_golden_set(golden / "drafts" / f"{DOC}.yaml")
    assert [question.question for question in questions] == ["What is one?", "Edited?"]


@pytest.mark.parametrize(
    ("changes", "reason"),
    [
        ({"question": " "}, "question: String should have at least 1 character"),
        ({"answer": " "}, "the answer is empty"),
        ({"type": "unanswerable"}, "cannot have expected passages"),
        ({"type": "multi_hop"}, "needs at least 2"),
        ({"passages": [{"page": 0, "text": "x"}]}, "expected passages 1 page: "),
    ],
)
def test_an_invalid_edit_is_refused_with_the_reason(
    client: TestClient, golden: Path, changes: dict[str, object], reason: str
) -> None:
    before = (golden / "drafts" / f"{DOC}.yaml").read_bytes()
    response = client.put(f"{URL}/questions/one", json=edit("accepted", **changes))
    assert response.status_code == 422
    assert reason in response.json()["detail"]
    assert (golden / "drafts" / f"{DOC}.yaml").read_bytes() == before
    assert ids(golden) == []


def test_an_interrupted_write_loses_nothing(golden: Path, monkeypatch: pytest.MonkeyPatch) -> None:
    question = load_golden_set(golden / "drafts" / f"{DOC}.yaml")[0]

    def fail(*_: object, **__: object) -> str:
        msg = "disk full"
        raise OSError(msg)

    with monkeypatch.context() as patch:
        patch.setattr(Path, "replace", fail)
        with pytest.raises(OSError, match="disk full"):
            decisions.decide(golden, question, "accepted")
    assert ids(golden / "drafts") == ["one", "two"]
    assert not list(golden.glob("*.*"))


def test_a_question_left_in_two_files_counts_as_decided(client: TestClient, golden: Path) -> None:
    write(golden, draft("one"))
    listed = client.get(URL).json()["questions"]
    assert [(item["id"], item["decision"]) for item in listed] == [
        ("two", "undecided"),
        ("one", "accepted"),
    ]


def test_check_locates_the_passages_and_reports_problems(client: TestClient, golden: Path) -> None:
    passages = [
        {"page": 1, "text": "\n".join(LINES[1:3])},
        {"page": 1, "text": "words the page does not hold"},
    ]
    write(golden / "drafts", draft("one", expected_passages=passages))
    check = client.get(f"{URL}/questions/one/check").json()
    assert [len(boxes) for boxes in check["boxes"]] == [2, 0]
    assert [problem.split(":")[0] for problem in check["problems"]] == [
        "the passage is not in the text of page 1",
        "the passage has 6 words",
    ]


def test_an_unanswerable_question_has_nothing_to_check(client: TestClient, golden: Path) -> None:
    write(golden / "drafts", draft("one", type="unanswerable", expected_passages=[]))
    assert client.get(f"{URL}/questions/one/check").json() == {"boxes": [], "problems": []}


def test_check_says_when_the_page_or_the_pdf_is_missing(
    client: TestClient, golden: Path, tmp_path: Path
) -> None:
    write(golden / "drafts", draft("one", expected_passages=[{"page": 9, "text": "x"}]))
    assert "1 pages, not 9" in client.get(f"{URL}/questions/one/check").json()["detail"]
    (tmp_path / f"{DOC}.pdf").unlink()
    response = client.get(f"{URL}/questions/one/check")
    assert response.status_code == 404
    assert "make corpus" in response.json()["detail"]


@pytest.mark.usefixtures("golden")
def test_unknown_documents_and_questions_are_not_found(client: TestClient) -> None:
    for name in ("nope", "..%2Fdrafts", f"{DOC}%2F..%2Fx"):
        assert client.get(f"/api/reviews/{name}").status_code == 404
        path = f"/api/reviews/{name}/questions/one"
        assert client.put(path, json=edit("accepted")).status_code == 404
    assert client.put(f"{URL}/questions/nope", json=edit("accepted")).status_code == 404
    assert client.get(f"{URL}/questions/nope/check").status_code == 404
