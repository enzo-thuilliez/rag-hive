"""A whole run through the API, with the real workflow and a fake LLM."""

import asyncio
import json
from collections.abc import Callable, Iterator, Sequence
from datetime import UTC, datetime
from pathlib import Path
from time import monotonic, sleep

import pytest
from fastapi.testclient import TestClient
from pydantic import BaseModel

from rag_hive.agents.planner import _Choice
from rag_hive.agents.profiler import _Language
from rag_hive.agents.qa_generator import _Draft
from rag_hive.config import Settings, get_settings
from rag_hive.core.models import ScoredChunk
from rag_hive.events.bus import RunEventBus, get_event_bus
from rag_hive.events.schema import AgentName, ProgressEvent
from rag_hive.llm import LLMMessage, LLMProvider, OllamaProvider
from rag_hive.rerankers.cross_encoder import CrossEncoderReranker
from rag_hive.runs.manager import CANCELLED, RunManager, get_run_manager
from rag_hive.runs.source import SavedRunEventSource, get_event_source
from rag_hive.runs.store import INTERRUPTED, RunStore, SavedRun
from tests.documents import text_at, write_pdf
from tests.fakes import FakeLLM
from tests.test_runs_sse import parse_frames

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
        run_dir=tmp_path / "runs",
        corpus_raw_dir=tmp_path,
        golden_dir=tmp_path,
        embedding_model="none",
        max_upload_mb=1,
    )


@pytest.fixture
def pdf(tmp_path: Path) -> bytes:
    page = [text_at(10, 20 + 20 * n, line, size=7) for n, line in enumerate(LINES)]
    return write_pdf(tmp_path / "source.pdf", [page]).read_bytes()


def use(
    client: TestClient,
    settings: Settings,
    *replies: BaseModel | str | Exception,
    llm: LLMProvider | None = None,
) -> None:
    bus = RunEventBus()
    store = RunStore(settings.run_dir)
    manager = RunManager(settings, bus, llm or FakeLLM(*replies), store)
    source = SavedRunEventSource(bus, store)
    overrides = client.app.dependency_overrides  # type: ignore[attr-defined]
    overrides[get_settings] = lambda: settings
    overrides[get_event_source] = lambda: source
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
    source = get_event_source()

    assert isinstance(source, SavedRunEventSource)
    assert source.bus is get_event_bus()
    assert get_run_manager() is get_run_manager()


def saved_run(client: TestClient, settings: Settings, pdf: bytes) -> str:
    """Run once, wait until it is saved, then act like a restarted backend."""
    run_id = str(next(run_events(client, upload(client, pdf)))["runId"])
    wait_for((settings.run_dir / run_id / "state.json").is_file)
    use(client, settings)
    return run_id


def test_a_run_survives_a_restart(client: TestClient, settings: Settings, pdf: bytes) -> None:
    use(client, settings, *REPLIES)
    document_id = upload(client, pdf)
    run_id = saved_run(client, settings, pdf)
    url = f"/api/runs/{run_id}"

    (listed,) = client.get("/api/runs").json()["runs"]
    results = client.get(f"{url}/results").json()
    question = client.get(f"{url}/questions/{results['questions'][0]['id']}").json()
    events = parse_frames(client.get(f"{url}/events").text)
    resumed = parse_frames(client.get(f"{url}/events", headers={"Last-Event-ID": "3"}).text)

    assert (listed["runId"], listed["documentId"]) == (run_id, document_id)
    assert listed["status"] == "finished"
    assert results["ranking"][0]["score"] == 1
    assert question["pipelines"][0]["hits"][0]["passages"] == [0]
    assert [frame["id"] for frame in events] == [str(n) for n in range(len(events))]
    assert events[-1]["event"] == "result"
    assert resumed == events[4:]


def test_a_run_cut_short_shows_as_failed(client: TestClient, settings: Settings) -> None:
    use(client, settings)
    store = RunStore(settings.run_dir)
    started = datetime(2026, 1, 1, tzinfo=UTC)
    store.create(SavedRun(run_id="cut", document_id="doc", started_at=started))
    (settings.run_dir / "cut" / "events.jsonl").write_text('{"runId": "cu', encoding="utf-8")

    (listed,) = client.get("/api/runs").json()["runs"]
    (event,) = parse_frames(client.get("/api/runs/cut/events").text)
    results = client.get("/api/runs/cut/results")

    assert listed["status"] == "failed"
    assert (event["event"], json.loads(event["data"])["message"]) == ("error", INTERRUPTED)
    assert (results.status_code, results.json()["detail"]) == (
        409,
        f"the run failed: {INTERRUPTED}",
    )


def test_a_run_cut_during_a_pipeline_blames_its_worker(settings: Settings) -> None:
    store = RunStore(settings.run_dir)
    started = datetime(2026, 1, 1, tzinfo=UTC)
    store.create(SavedRun(run_id="cut", document_id="doc", started_at=started))
    event = ProgressEvent(
        run_id="cut",
        seq=0,
        timestamp=started,
        agent=AgentName.WORKER,
        agent_instance_id="worker-2",
        parent_instance_id="qa_generator",
        message="Parsing",
    )
    store.add_event(event)

    first, last = store.events("cut")

    assert first == event
    assert (last.seq, last.agent_instance_id, last.type) == (1, "worker-2", "error")


def test_a_run_saved_in_another_format_says_so(client: TestClient, settings: Settings) -> None:
    use(client, settings)
    started = datetime(2026, 1, 1, tzinfo=UTC)
    run = SavedRun(run_id="old", document_id="doc", started_at=started)
    RunStore(settings.run_dir).create(run)
    (settings.run_dir / "old" / "state.json").write_text("{}", encoding="utf-8")

    results = client.get("/api/runs/old/results")

    assert results.status_code == 409
    assert "another version" in results.json()["detail"]


def test_a_run_goes_on_when_it_cannot_be_saved(
    client: TestClient, settings: Settings, pdf: bytes
) -> None:
    settings.run_dir.write_text("a file where the folder should be", encoding="utf-8")
    use(client, settings, *REPLIES)

    run_id = next(run_events(client, upload(client, pdf)))["runId"]

    assert client.get(f"/api/runs/{run_id}/results").status_code == 200
    assert client.get("/api/runs").json() == {"runs": []}


class HangingLLM(FakeLLM):
    """Never answers."""

    async def complete_structured[M: BaseModel](
        self, messages: Sequence[LLMMessage], schema: type[M], *, temperature: float = 0.0
    ) -> M:
        await asyncio.Event().wait()
        return await super().complete_structured(messages, schema, temperature=temperature)


def test_a_run_can_be_cancelled(client: TestClient, settings: Settings, pdf: bytes) -> None:
    use(client, settings, llm=HangingLLM())
    document = {"documentId": upload(client, pdf)}
    run_id = client.post("/api/runs", json=document).json()["runId"]
    refused = client.post("/api/runs", json=document)

    cancelled = client.post(f"/api/runs/{run_id}/cancel")
    events = parse_frames(client.get(f"/api/runs/{run_id}/events").text)
    again = client.post(f"/api/runs/{run_id}/cancel")
    accepted = client.post("/api/runs", json=document)

    assert (refused.status_code, accepted.status_code) == (409, 202)
    assert "another run is going on" in refused.json()["detail"]
    assert cancelled.status_code == 204
    last = json.loads(events[-1]["data"])
    assert (last["type"], last["message"], last["recoverable"]) == ("error", CANCELLED, False)
    assert (again.status_code, again.json()["detail"]) == (409, "the run is already over")
    assert client.post("/api/runs/nope/cancel").status_code == 404
    wait_for(lambda: '"cancelled":true' in (settings.run_dir / run_id / "run.json").read_text())
    client.post(f"/api/runs/{accepted.json()['runId']}/cancel")
    use(client, settings)
    listed = {run["runId"]: run["status"] for run in client.get("/api/runs").json()["runs"]}
    assert listed[run_id] == "cancelled"


def wait_for(ready: Callable[[], bool]) -> None:
    deadline = monotonic() + 5
    while not ready() and monotonic() < deadline:
        sleep(0.01)
    assert ready()


def test_a_run_only_compares_the_chosen_components(
    client: TestClient, settings: Settings, pdf: bytes
) -> None:
    use(client, settings, *REPLIES)
    body = {
        "documentId": upload(client, pdf),
        "components": {"parsers": ["pypdf"], "chunkers": ["recursive"], "retrievers": ["bm25"]},
    }

    run_id = client.post("/api/runs", json=body).json()["runId"]
    client.get(f"/api/runs/{run_id}/events")

    ranking = client.get(f"/api/runs/{run_id}/results").json()["ranking"]
    assert [
        (row["pipeline"]["parser"], row["pipeline"]["chunker"], row["pipeline"]["retriever"])
        for row in ranking
    ] == [("pypdf", "recursive", "bm25")]


@pytest.mark.parametrize(
    ("change", "reason"),
    [
        ({"parsers": ["magic"]}, "can't use the magic parser: there is no such component"),
        ({"retrievers": ["colpali"]}, "colpali retriever needs the page chunker"),
        ({"rerankers": ["magic"]}, "can't use the magic reranker: there is no such component"),
        ({"rerankers": ["cross-encoder"]}, "can't use the cross-encoder reranker: install it"),
        ({"chunkers": ["agentic"]}, "can't use the agentic chunker: start Ollama"),
    ],
)
def test_components_that_cannot_run_are_refused(  # noqa: PLR0913, PLR0917 -- fixtures
    client: TestClient,
    settings: Settings,
    pdf: bytes,
    monkeypatch: pytest.MonkeyPatch,
    change: dict[str, list[str]],
    reason: str,
) -> None:
    monkeypatch.setattr(OllamaProvider, "missing", classmethod(lambda _cls: "start Ollama"))
    monkeypatch.setattr(CrossEncoderReranker, "missing", classmethod(lambda _cls: "install it"))
    use(client, settings)
    chosen = {"parsers": ["pypdf"], "chunkers": ["fixed"], "retrievers": ["bm25"], **change}

    refused = client.post(
        "/api/runs", json={"documentId": upload(client, pdf), "components": chosen}
    )

    assert refused.status_code == 422
    assert reason in refused.json()["detail"]


def test_the_components_say_why_they_cannot_run(
    client: TestClient, monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.setattr(OllamaProvider, "missing", classmethod(lambda _cls: "start Ollama"))

    body = client.get("/api/components").json()

    chunkers = {item["name"]: item["missing"] for item in body["chunkers"]}
    assert (chunkers["agentic"], chunkers["fixed"]) == ("start Ollama", None)
    retrievers = {item["name"]: item for item in body["retrievers"]}
    assert (retrievers["dense"]["usesEmbeddings"], retrievers["dense"]["onlyWith"]) == (True, None)
    assert retrievers["colpali"]["onlyWith"] == "page"
    assert [item["name"] for item in body["embedders"]] == ["sentence-transformers"]
    assert [item["name"] for item in body["rerankers"]] == ["cross-encoder"]


def test_a_run_compares_pipelines_with_and_without_a_reranker(
    client: TestClient, settings: Settings, pdf: bytes, monkeypatch: pytest.MonkeyPatch
) -> None:
    async def reverse(
        _self: CrossEncoderReranker, _query: str, hits: Sequence[ScoredChunk]
    ) -> list[ScoredChunk]:
        return list(reversed(hits))

    monkeypatch.setattr(CrossEncoderReranker, "missing", classmethod(lambda _cls: None))
    monkeypatch.setattr(CrossEncoderReranker, "rerank", reverse)
    use(client, settings, *REPLIES)
    components = {
        "parsers": ["pypdf"],
        "chunkers": ["recursive"],
        "retrievers": ["bm25"],
        "rerankers": ["cross-encoder"],
    }
    body = {"documentId": upload(client, pdf), "components": components}

    run_id = client.post("/api/runs", json=body).json()["runId"]
    client.get(f"/api/runs/{run_id}/events")

    ranking = client.get(f"/api/runs/{run_id}/results").json()["ranking"]
    assert {row["pipeline"]["reranker"] for row in ranking} == {None, "cross-encoder"}
    assert [row["error"] for row in ranking] == [None, None]
