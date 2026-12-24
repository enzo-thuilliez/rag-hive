"""A whole run through the API, with the real workflow and a fake LLM."""

import json
from collections.abc import Iterator
from pathlib import Path

import pytest
from fastapi.testclient import TestClient
from pydantic import BaseModel

from rag_hive.agents.planner import _Choice
from rag_hive.agents.profiler import _Language
from rag_hive.agents.qa_generator import _Draft
from rag_hive.config import Settings, get_settings
from rag_hive.events.bus import RunEventBus, get_event_bus
from rag_hive.events.source import get_event_source
from rag_hive.runs.manager import RunManager, get_run_manager
from tests.documents import text_at, write_pdf
from tests.fakes import FakeLLM

LINES = [" ".join(f"word{n}{letter}" for letter in "abcdefgh") for n in range(12)]
REPLIES: list[BaseModel | str] = [
    _Language(language="en"),
    _Choice(
        parsers=["pypdf"], chunkers=["fixed"], retrievers=["bm25", "dense"], rationale="Small."
    ),
    _Draft(question="What is word3a?", answer="A word.", passage="\n".join(LINES[3:6])),
    "Use bm25.",
]


@pytest.fixture
def settings(tmp_path: Path) -> Settings:
    return Settings(
        upload_dir=tmp_path / "uploads",
        corpus_raw_dir=tmp_path,
        golden_dir=tmp_path,
        embedding_model="none",
        max_upload_mb=1,
    )


@pytest.fixture
def pdf(tmp_path: Path) -> bytes:
    page = [text_at(10, 20 + 20 * n, line, size=7) for n, line in enumerate(LINES)]
    return write_pdf(tmp_path / "source.pdf", [page]).read_bytes()


def use(client: TestClient, settings: Settings, *replies: BaseModel | str | Exception) -> None:
    bus = RunEventBus()
    manager = RunManager(settings, bus, FakeLLM(*replies))
    overrides = client.app.dependency_overrides  # type: ignore[attr-defined]
    overrides[get_settings] = lambda: settings
    overrides[get_event_source] = lambda: bus
    overrides[get_run_manager] = lambda: manager


def upload(client: TestClient, content: bytes, name: str = "My report.pdf") -> str:
    response = client.post("/api/documents", params={"name": name}, content=content)
    assert response.status_code == 201
    document_id = response.json()["documentId"]
    assert isinstance(document_id, str)
    return document_id


def run_events(client: TestClient, document_id: str) -> Iterator[dict[str, object]]:
    response = client.post("/api/runs", json={"documentId": document_id})
    assert response.status_code == 202
    stream = client.get(f"/api/runs/{response.json()['runId']}/events").text
    for line in stream.splitlines():
        if line.startswith("data: "):
            yield json.loads(line.removeprefix("data: "))


def test_an_uploaded_pdf_runs_to_the_final_event(
    client: TestClient, settings: Settings, pdf: bytes
) -> None:
    use(client, settings, *REPLIES)

    events = list(run_events(client, upload(client, pdf)))

    assert [event["seq"] for event in events] == list(range(len(events)))
    assert {event["agent"] for event in events} == {
        "profiler", "planner", "qa_generator", "worker", "judge", "reporter",
    }  # fmt: skip
    errors = [event for event in events if event["type"] == "error"]
    assert [(e["agentInstanceId"], e["recoverable"]) for e in errors] == [("worker-2", True)]
    assert (events[-1]["agent"], events[-1]["type"]) == ("reporter", "result")
    assert events[-1]["data"]["bestConfigId"] == "cfg-1"  # type: ignore[index]


def test_a_finished_run_can_be_ranked_on_any_metric(
    client: TestClient, settings: Settings, pdf: bytes
) -> None:
    use(client, settings, *REPLIES)
    run_id = next(run_events(client, upload(client, pdf)))["runId"]
    url = f"/api/runs/{run_id}/results"

    results = client.get(url).json()

    assert (results["questionSource"], results["summary"]) == ("generated", "Use bm25.")
    assert results["metric"] == results["metrics"][0] == "recall@2000 tokens"
    assert [question["text"] for question in results["questions"]] == ["What is word3a?"]
    best, failed = results["ranking"]
    assert best["pipeline"]["embedder"] is None
    assert (best["score"], best["values"], best["error"]) == (1, [1], None)
    assert (failed["score"], failed["values"]) == (None, [])
    assert failed["error"]
    assert client.get(url, params={"metric": "mrr"}).json()["metric"] == "mrr"
    other_type = client.get(url, params={"questionType": "table"}).json()
    assert other_type["questions"] == []
    assert client.get(url, params={"metric": "nope"}).status_code == 422


def test_a_question_shows_its_passage_and_who_found_it(
    client: TestClient, settings: Settings, pdf: bytes
) -> None:
    use(client, settings, *REPLIES)
    document_id = upload(client, pdf)
    run_id = next(run_events(client, document_id))["runId"]
    question_id = client.get(f"/api/runs/{run_id}/results").json()["questions"][0]["id"]

    detail = client.get(f"/api/runs/{run_id}/questions/{question_id}").json()

    assert detail["documentId"] == document_id
    # The passage is lines 3 to 5, drawn at y = 80, 100 and 120.
    (passage,) = detail["passages"]
    assert [round(box["y1"], -1) for box in passage["boxes"]] == [80, 100, 120]
    assert all(box["x0"] == pytest.approx(10, abs=2) for box in passage["boxes"])
    found, failed = detail["pipelines"]
    assert found["hits"][0]["passages"] == [0]
    assert (failed["hits"], bool(failed["error"])) == ([], True)
    assert client.get(f"/api/runs/{run_id}/questions/nope").status_code == 404


def test_pages_are_served_as_images(client: TestClient, settings: Settings, pdf: bytes) -> None:
    use(client, settings)
    pages = f"/api/documents/{upload(client, pdf)}/pages"

    image = client.get(f"{pages}/1")

    assert image.headers["content-type"] == "image/png"
    assert image.content.startswith(b"\x89PNG")
    assert client.get(f"{pages}/2").status_code == 404
    assert client.get("/api/documents/nope/pages/1").status_code == 404


def test_runs_without_results_say_why(client: TestClient, settings: Settings, pdf: bytes) -> None:
    use(client, settings, RuntimeError("Ollama is not running"))
    run_id = next(run_events(client, upload(client, pdf)))["runId"]

    failed = client.get(f"/api/runs/{run_id}/results")

    assert failed.status_code == 409
    assert failed.json()["detail"] == "the run failed: Ollama is not running"
    assert client.get("/api/runs/nope/results").status_code == 404


def test_a_failing_agent_ends_the_run_with_its_reason(
    client: TestClient, settings: Settings, pdf: bytes
) -> None:
    use(client, settings, RuntimeError("Ollama is not running"))

    events = list(run_events(client, upload(client, pdf)))

    assert [event["type"] for event in events].count("error") == 1
    assert events[-1]["message"] == "Ollama is not running"
    assert events[-1]["recoverable"] is False


def test_documents_that_cannot_run_are_refused(client: TestClient, settings: Settings) -> None:
    use(client, settings)

    unknown = client.post("/api/runs", json={"documentId": "../source"})
    missing = client.post("/api/runs", json={"documentId": "ecb-economic-bulletin-2026-06"})

    assert unknown.status_code == 404
    assert missing.status_code == 409
    assert "make corpus" in missing.json()["detail"]


def test_uploads_are_checked_and_named_safely(
    client: TestClient, settings: Settings, pdf: bytes
) -> None:
    use(client, settings)

    first = upload(client, pdf, "../../Rapport été 2026.pdf")

    assert first.startswith("rapport-t-2026-")
    assert upload(client, pdf, "../../Rapport été 2026.pdf") == first
    assert [path.stem for path in settings.upload_dir.iterdir()] == [first]
    text = client.post("/api/documents", params={"name": "a.pdf"}, content=b"hello world")
    large = client.post(
        "/api/documents", params={"name": "a.pdf"}, content=b"%PDF-" + b"0" * 1024 * 1024
    )
    assert (text.status_code, large.status_code) == (415, 413)


def test_lists_the_corpus_then_the_uploads(
    client: TestClient, settings: Settings, pdf: bytes, tmp_path: Path
) -> None:
    use(client, settings)
    (tmp_path / "ecb-economic-bulletin-2026-06.pdf").write_bytes(pdf)
    uploaded = upload(client, pdf)

    *corpus, last = client.get("/api/documents").json()["documents"]

    ready = [document for document in corpus if document["ready"]]
    assert [document["id"] for document in ready] == ["ecb-economic-bulletin-2026-06"]
    assert ready[0]["title"] == "ECB Economic Bulletin, Issue 6 / 2026"
    assert ready[0]["pages"] > 0
    assert last == {
        "id": uploaded, "title": uploaded, "pages": None, "ready": True, "goldenQuestions": 0,
    }  # fmt: skip


def test_the_app_shares_one_bus_and_manager() -> None:
    assert get_event_source() is get_event_bus()
    assert get_run_manager() is get_run_manager()
