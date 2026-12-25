import pytest

from rag_hive.agents.context import AgentEmitter
from rag_hive.events.schema import AgentName, ErrorEvent, HandoffEvent
from tests.fakes import RUN_ID, fake_context, published, types

pytestmark = pytest.mark.anyio


async def test_an_agent_that_succeeds() -> None:
    context, bus = fake_context()
    emitter = AgentEmitter(context.events, RUN_ID, AgentName.WORKER, "worker-1", "qa_generator")

    with emitter.working("Run cfg-1") as emit:
        emit.tool_call("pypdf", {"pages": 3})
        emit.progress("Parsed", 0.5)
        emit.handoff(AgentName.JUDGE, "Done")
        emit.result("5 questions", {"chunks": 12})

    events = await published(bus)
    assert types(events) == ["agent_started", "tool_call", "progress", "handoff", "result"]
    assert [event.seq for event in events] == [0, 1, 2, 3, 4]
    assert {event.agent_instance_id for event in events} == {"worker-1"}
    assert {event.parent_instance_id for event in events} == {"qa_generator"}
    assert isinstance(events[3], HandoffEvent)
    assert events[3].to_agent == AgentName.JUDGE


@pytest.mark.parametrize("recoverable", [True, False])
async def test_an_agent_that_fails(recoverable: bool) -> None:  # noqa: FBT001 -- test parameter
    context, bus = fake_context()
    emitter = AgentEmitter(context.events, RUN_ID, AgentName.PROFILER)

    with (
        pytest.raises(KeyError),
        emitter.working("Profile", recoverable=recoverable),
    ):
        raise KeyError

    events = await published(bus)
    assert types(events) == ["agent_started", "error"]
    assert isinstance(events[1], ErrorEvent)
    assert events[1].message == "KeyError"
    assert events[1].recoverable is recoverable
