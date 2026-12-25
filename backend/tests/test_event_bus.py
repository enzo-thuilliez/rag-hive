import asyncio
from datetime import UTC, datetime

import pytest

from rag_hive.events.bus import RunClosedError, RunEventBus, UnknownRunError
from rag_hive.events.schema import AgentEvent, AgentName, ProgressEvent

pytestmark = pytest.mark.anyio


def event(message: str, run_id: str = "run-1") -> ProgressEvent:
    return ProgressEvent(
        run_id=run_id,
        seq=99,
        timestamp=datetime(2000, 1, 1, tzinfo=UTC),
        agent=AgentName.PROFILER,
        message=message,
    )


async def collect(bus: RunEventBus, run_id: str = "run-1", after: int | None = None) -> list[str]:
    return [f"{e.seq}:{getattr(e, 'message', '')}" async for e in bus.stream(run_id, after)]


@pytest.fixture
def bus() -> RunEventBus:
    bus = RunEventBus()
    bus.open("run-1")
    return bus


async def test_events_are_numbered_and_dated_by_the_bus(bus: RunEventBus) -> None:
    sent: list[AgentEvent] = [bus.publish(event("a")), bus.publish(event("b"))]

    assert [item.seq for item in sent] == [0, 1]
    assert all(item.timestamp.year > 2000 for item in sent)


async def test_a_live_stream_gets_events_as_they_come(bus: RunEventBus) -> None:
    streams = [asyncio.create_task(collect(bus)) for _ in range(2)]
    for message in "abc":
        await asyncio.sleep(0)
        bus.publish(event(message))
    bus.close("run-1")

    assert await asyncio.gather(*streams) == [["0:a", "1:b", "2:c"]] * 2


async def test_a_late_stream_gets_the_past_then_the_rest(bus: RunEventBus) -> None:
    bus.publish(event("a"))
    bus.publish(event("b"))
    late = asyncio.create_task(collect(bus))
    resumed = asyncio.create_task(collect(bus, after=0))
    await asyncio.sleep(0)
    bus.publish(event("c"))
    bus.close("run-1")

    assert await late == ["0:a", "1:b", "2:c"]
    assert await resumed == ["1:b", "2:c"]
    assert await collect(bus, after=2) == []


async def test_two_runs_do_not_mix(bus: RunEventBus) -> None:
    bus.open("run-2")
    bus.publish(event("a"))
    bus.publish(event("b", "run-2"))
    bus.close("run-1")
    bus.close("run-2")

    assert await collect(bus) == ["0:a"]
    assert await collect(bus, "run-2") == ["0:b"]


async def test_misuse_is_rejected(bus: RunEventBus) -> None:
    with pytest.raises(ValueError, match="already exists"):
        bus.open("run-1")
    with pytest.raises(UnknownRunError, match="nope"):
        bus.publish(event("a", "nope"))
    with pytest.raises(UnknownRunError):
        await collect(bus, "nope")
    bus.close("run-1")
    bus.close("run-1")
    with pytest.raises(RunClosedError, match="progress"):
        bus.publish(event("a"))
    assert "run-1" in bus
    assert "nope" not in bus
