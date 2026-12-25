"""Runs saved on disk, one folder each, so they survive a restart (ADR-013).

- `run.json`: the document and the start time, written when the run starts.
- `events.jsonl`: one event per line, added as they are published.
- `state.json`: everything a finished run knows. A run without it failed or was cut short.
"""

from datetime import datetime
from pathlib import Path

from pydantic import AwareDatetime, ValidationError

from rag_hive.agents.state import WorkflowState
from rag_hive.core.data import DataModel
from rag_hive.events.bus import UnknownRunError
from rag_hive.events.schema import AgentEvent, AgentName, ErrorEvent, agent_event_adapter

INTERRUPTED = "the backend stopped before the end of the run"
"""Why a run without a last event failed."""


class UnreadableRunError(RuntimeError):
    """The run was saved in a format this version can't read."""


class SavedRun(DataModel):
    """Content of `run.json`."""

    run_id: str
    document_id: str
    started_at: AwareDatetime
    cancelled: bool = False


class RunStore:
    """Reads and writes the folders of the runs. Every method blocks."""

    def __init__(self, folder: Path) -> None:
        """Use `folder`, created with the first run."""
        self._folder = folder

    def create(self, run: SavedRun) -> None:
        """Save the start of a run."""
        folder = self._folder / run.run_id
        folder.mkdir(parents=True)
        _replace(folder / "run.json", run.model_dump_json())

    def mark_cancelled(self, run: SavedRun) -> None:
        """Save that someone stopped the run."""
        cancelled = run.model_copy(update={"cancelled": True})
        _replace(self._folder / run.run_id / "run.json", cancelled.model_dump_json())

    def add_event(self, event: AgentEvent) -> None:
        """Save one more event of a run."""
        line = agent_event_adapter.dump_json(event).decode()
        with (self._folder / event.run_id / "events.jsonl").open("a", encoding="utf-8") as file:
            file.write(f"{line}\n")

    def finish(self, state: WorkflowState) -> None:
        """Save the results of a run."""
        _replace(self._folder / state.run_id / "state.json", state.model_dump_json())

    def runs(self) -> list[tuple[SavedRun, bool]]:
        """Return every saved run and whether it has results, latest first."""
        found = []
        for path in self._folder.glob("*/run.json"):
            try:
                run = SavedRun.model_validate_json(path.read_bytes())
            except ValidationError:
                continue  # Cut short while it was being written.
            found.append((run, path.with_name("state.json").is_file()))
        return sorted(found, key=lambda item: item[0].started_at, reverse=True)

    def events(self, run_id: str) -> list[AgentEvent]:
        """Return the events of a run that is over.

        The last one always says how it ended: an error is added when the run was cut short.

        Raises:
            UnknownRunError: If no such run was saved.
        """
        path = self._find(run_id) / "events.jsonl"
        lines = path.read_bytes().splitlines() if path.is_file() else []
        events: list[AgentEvent] = []
        for line in lines:
            try:
                events.append(agent_event_adapter.validate_json(line))
            except ValidationError:
                break  # The backend stopped in the middle of a line.
        last = events[-1] if events else None
        if last is None or not _is_final(last):
            started = SavedRun.model_validate_json(path.with_name("run.json").read_bytes())
            timestamp = last.timestamp if last else started.started_at
            failure = fatal_error(run_id, last, INTERRUPTED, timestamp)
            events.append(failure.model_copy(update={"seq": len(events)}))
        return events

    def state(self, run_id: str) -> WorkflowState | None:
        """Return the results of a run, or None if it has none.

        Raises:
            UnknownRunError: If no such run was saved.
            UnreadableRunError: If another version of RAG Hive saved it.
        """
        path = self._find(run_id) / "state.json"
        if not path.is_file():
            return None
        try:
            return WorkflowState.model_validate_json(path.read_bytes())
        except ValidationError as error:
            msg = "the run was saved by another version of RAG Hive, start it again"
            raise UnreadableRunError(msg) from error

    def _find(self, run_id: str) -> Path:
        """Return the folder of a run.

        The id comes from a request, so it is compared with the folders, never joined to a path.
        """
        for path in self._folder.glob("*/run.json"):
            if path.parent.name == run_id:
                return path.parent
        msg = f"unknown run {run_id!r}"
        raise UnknownRunError(msg)


def _replace(path: Path, content: str) -> None:
    """Write a file that is whole or not there at all, even if the backend stops."""
    partial = path.with_suffix(".tmp")
    partial.write_text(content, encoding="utf-8")
    partial.replace(path)


def fatal_error(
    run_id: str, last: AgentEvent | None, message: str, timestamp: datetime
) -> ErrorEvent:
    """Return the event that ends a failed run, on behalf of the agent that was working.

    Its `seq` is 0: number it before sending it.
    """
    return ErrorEvent(
        run_id=run_id,
        seq=0,
        timestamp=timestamp,
        agent=last.agent if last else AgentName.PROFILER,
        agent_instance_id=last.agent_instance_id if last else None,
        parent_instance_id=last.parent_instance_id if last else None,
        message=message,
    )


def _is_final(event: AgentEvent) -> bool:
    """Return whether an event ends its run (ADR-011)."""
    if isinstance(event, ErrorEvent):
        return not event.recoverable
    return event.agent is AgentName.REPORTER and event.type == "result"
