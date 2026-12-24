"""In-memory event bus: agents publish a run's events, the SSE endpoint streams them (ADR-011)."""

import asyncio
from collections.abc import AsyncIterator
from dataclasses import dataclass, field
from datetime import UTC, datetime
from functools import lru_cache
from typing import Protocol

from rag_hive.events.schema import AgentEvent


class UnknownRunError(LookupError):
    """No run was opened under that id."""


class RunClosedError(RuntimeError):
    """The run is over: nothing can be published to it."""


class EventPublisher(Protocol):
    """Where agents publish their events."""

    def publish(self, event: AgentEvent) -> AgentEvent:
        """Number `event`, send it to the run's streams and return it as sent."""
        ...


@dataclass(slots=True)
class _Run:
    """One run's events so far, and how its streams wait for the next one."""

    events: list[AgentEvent] = field(default_factory=list)
    closed: bool = False
    changed: asyncio.Event = field(default_factory=asyncio.Event)

    def notify(self) -> None:
        """Wake every waiting stream. Later waits use a new event."""
        self.changed.set()
        self.changed = asyncio.Event()


class RunEventBus:
    """Keeps every event of every run of this process, so a stream can start or resume late.

    Implements `EventPublisher` and `RunEventSource`. Use it from one event loop only. Events are
    lost when the process stops.
    """

    def __init__(self) -> None:
        """Start without any run."""
        self._runs: dict[str, _Run] = {}

    def __contains__(self, run_id: object) -> bool:
        """Return whether a run was opened under that id."""
        return run_id in self._runs

    def open(self, run_id: str) -> None:
        """Start a run, so it can receive events and be streamed.

        Raises:
            ValueError: If the run already exists.
        """
        if run_id in self._runs:
            msg = f"run {run_id!r} already exists"
            raise ValueError(msg)
        self._runs[run_id] = _Run()

    def publish(self, event: AgentEvent) -> AgentEvent:
        """Add an event to its run. Its `seq` and `timestamp` are replaced by the bus's own.

        Raises:
            UnknownRunError: If the run was not opened.
            RunClosedError: If the run is over.
        """
        run = self._get(event.run_id)
        if run.closed:
            msg = f"run {event.run_id!r} is over, cannot publish {event.type!r}"
            raise RunClosedError(msg)
        sent = event.model_copy(update={"seq": len(run.events), "timestamp": datetime.now(UTC)})
        run.events.append(sent)
        run.notify()
        return sent

    def last_event(self, run_id: str) -> AgentEvent | None:
        """Return the run's latest event, or None before the first one.

        Raises:
            UnknownRunError: If the run was not opened.
        """
        events = self._get(run_id).events
        return events[-1] if events else None

    def close(self, run_id: str) -> None:
        """End a run: its streams finish once they have sent every event. Can be repeated.

        Raises:
            UnknownRunError: If the run was not opened.
        """
        run = self._get(run_id)
        run.closed = True
        run.notify()

    def stream(self, run_id: str, after_seq: int | None) -> AsyncIterator[AgentEvent]:
        """Yield the run's events, past then live, until it is closed.

        See `RunEventSource.stream`.

        Raises:
            UnknownRunError: If the run was not opened. Raised by the call, before any event.
        """
        return _follow(self._get(run_id), 0 if after_seq is None else after_seq + 1)

    def _get(self, run_id: str) -> _Run:
        """Return a run by id."""
        try:
            return self._runs[run_id]
        except KeyError:
            msg = f"unknown run {run_id!r}"
            raise UnknownRunError(msg) from None


async def _follow(run: _Run, position: int) -> AsyncIterator[AgentEvent]:
    """Yield a run's events from `position` on, until it is closed."""
    while True:
        while position < len(run.events):
            yield run.events[position]
            position += 1
        if run.closed:
            return
        await run.changed.wait()


@lru_cache
def get_event_bus() -> RunEventBus:
    """Return the process-wide bus, shared by the runs and the SSE endpoint."""
    return RunEventBus()
