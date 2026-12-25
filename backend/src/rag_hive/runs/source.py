"""Where the SSE endpoint reads events: the bus for live runs, the disk for older ones."""

from collections.abc import AsyncIterator
from functools import lru_cache

from rag_hive.config import get_settings
from rag_hive.events.bus import RunEventBus, get_event_bus
from rag_hive.events.schema import AgentEvent
from rag_hive.events.source import RunEventSource
from rag_hive.runs.store import RunStore


class SavedRunEventSource:
    """Streams the runs of this process from the bus, and the others from the store."""

    def __init__(self, bus: RunEventBus, store: RunStore) -> None:
        """Read from both."""
        self.bus = bus
        self._store = store

    def stream(self, run_id: str, after_seq: int | None) -> AsyncIterator[AgentEvent]:
        """Yield the run's events. See `RunEventSource.stream`.

        Raises:
            UnknownRunError: If neither has the run.
        """
        if run_id in self.bus:
            return self.bus.stream(run_id, after_seq)
        first = 0 if after_seq is None else after_seq + 1
        return _replay(self._store.events(run_id)[first:])


async def _replay(events: list[AgentEvent]) -> AsyncIterator[AgentEvent]:
    """Yield events that are already known."""
    for event in events:
        yield event


@lru_cache
def get_event_source() -> RunEventSource:
    """FastAPI dependency returning the active event source. Overridden in tests."""
    return SavedRunEventSource(get_event_bus(), RunStore(get_settings().run_dir))
