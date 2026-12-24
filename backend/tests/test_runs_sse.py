import asyncio
from collections.abc import AsyncIterator
from datetime import UTC, datetime

import pytest
from fastapi.testclient import TestClient

from rag_hive.events.bus import get_event_bus
from rag_hive.events.schema import AgentEvent, AgentName, ProgressEvent, agent_event_adapter
from rag_hive.events.source import get_event_source
from rag_hive.events.sse import KEEPALIVE, format_sse, sse_frames


class FakeEventSource:
    """Replays fixed events and records how it was called."""

    def __init__(self, events: list[AgentEvent]) -> None:
        self.events = events
        self.calls: list[tuple[str, int | None]] = []

    async def stream(self, run_id: str, after_seq: int | None) -> AsyncIterator[AgentEvent]:
        self.calls.append((run_id, after_seq))
        for event in self.events:
            yield event


def make_events(count: int) -> list[AgentEvent]:
    return [
        ProgressEvent(
            run_id="run-1",
            seq=seq,
            timestamp=datetime(2026, 1, 1, tzinfo=UTC),
            agent=AgentName.PROFILER,
            message=f"step {seq}",
        )
        for seq in range(1, count + 1)
    ]


def parse_frames(body: str) -> list[dict[str, str]]:
    frames = []
    for raw in body.split("\n\n"):
        if not raw.strip():
            continue
        fields = dict(line.split(": ", 1) for line in raw.splitlines())
        frames.append(fields)
    return frames


def use_source(client: TestClient, source: FakeEventSource) -> None:
    client.app.dependency_overrides[get_event_source] = lambda: source  # type: ignore[attr-defined]


def test_default_source_is_the_event_bus(client: TestClient) -> None:
    bus = get_event_bus()
    bus.open("sse-test")
    bus.publish(make_events(1)[0].model_copy(update={"run_id": "sse-test"}))
    bus.close("sse-test")

    response = client.get("/api/runs/sse-test/events")

    assert response.status_code == 200
    assert response.headers["content-type"].startswith("text/event-stream")
    assert [frame["id"] for frame in parse_frames(response.text)] == ["0"]


def test_unknown_run_is_not_found(client: TestClient) -> None:
    response = client.get("/api/runs/nope/events")

    assert response.status_code == 404
    assert "nope" in response.json()["detail"]


def test_frames_carry_seq_as_id_and_type_as_event(client: TestClient) -> None:
    source = FakeEventSource(make_events(2))
    use_source(client, source)

    frames = parse_frames(client.get("/api/runs/run-1/events").text)

    assert [frame["id"] for frame in frames] == ["1", "2"]
    assert {frame["event"] for frame in frames} == {"progress"}
    first = agent_event_adapter.validate_json(frames[0]["data"])
    assert first == source.events[0]
    assert source.calls == [("run-1", None)]


def test_last_event_id_resumes_after_that_seq(client: TestClient) -> None:
    source = FakeEventSource(make_events(4))
    use_source(client, source)

    response = client.get("/api/runs/run-1/events", headers={"Last-Event-ID": "2"})

    assert source.calls == [("run-1", 2)]
    assert [frame["id"] for frame in parse_frames(response.text)] == ["3", "4"]


def test_invalid_last_event_id_is_rejected(client: TestClient) -> None:
    for bad in ("abc", "-1"):
        response = client.get("/api/runs/run-1/events", headers={"Last-Event-ID": bad})
        assert response.status_code == 400


@pytest.mark.anyio
async def test_a_silent_stream_sends_comments_and_loses_no_event() -> None:
    first, second = make_events(2)
    resume = asyncio.Event()

    async def events() -> AsyncIterator[AgentEvent]:
        yield first
        await resume.wait()
        yield second

    stream = sse_frames(events(), keepalive_seconds=0.01)
    seen = [await anext(stream) for _ in range(3)]
    resume.set()
    rest = [frame async for frame in stream if frame != KEEPALIVE]

    assert seen == [format_sse(first), KEEPALIVE, KEEPALIVE]
    assert rest == [format_sse(second)]


@pytest.mark.anyio
async def test_a_client_that_leaves_stops_the_read() -> None:
    stopped = asyncio.Event()

    async def events() -> AsyncIterator[AgentEvent]:
        try:
            await asyncio.Event().wait()
        finally:
            stopped.set()
        yield make_events(1)[0]

    stream = sse_frames(events(), keepalive_seconds=0.01)
    assert await anext(stream) == KEEPALIVE
    await stream.aclose()  # type: ignore[attr-defined]  # an async generator

    await asyncio.wait_for(stopped.wait(), timeout=1)
