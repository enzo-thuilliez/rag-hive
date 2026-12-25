"""What every agent receives besides its input: the LLM and a way to publish events (ADR-011)."""

from collections.abc import Iterator, Mapping, Sequence
from contextlib import contextmanager
from dataclasses import dataclass, field
from datetime import UTC, datetime
from pathlib import Path
from typing import Self, TypedDict

from pydantic import JsonValue

from rag_hive.benchmark.pipeline import PipelineRunner
from rag_hive.events.bus import EventPublisher
from rag_hive.events.schema import (
    AgentName,
    AgentStartedEvent,
    ErrorEvent,
    HandoffEvent,
    ProgressEvent,
    ResultEvent,
    ToolCallEvent,
)
from rag_hive.llm import LLMProvider


@dataclass(frozen=True, slots=True)
class AgentContext:
    """The run's services, given to the graph as its runtime context.

    Attributes:
        llm: The model agents talk to.
        events: Where agents publish their events.
        runners: One runner per document and page selection, so workers share stages.
        parsed_dir: Folder of the documents already parsed. None: always parse.
    """

    llm: LLMProvider
    events: EventPublisher
    runners: dict[tuple[Path, tuple[int, ...] | None], PipelineRunner] = field(default_factory=dict)
    parsed_dir: Path | None = None

    def runner(self, pdf_path: Path, pages: Sequence[int] | None) -> PipelineRunner:
        """Return the runner every worker of this run uses for a document."""
        key = (pdf_path, None if pages is None else tuple(pages))
        if key not in self.runners:
            self.runners[key] = PipelineRunner(pdf_path, pages, self.parsed_dir)
        return self.runners[key]


class _Envelope(TypedDict):
    """Fields shared by an agent's events. The bus replaces `seq` and `timestamp`."""

    run_id: str
    seq: int
    timestamp: datetime
    agent: AgentName
    agent_instance_id: str | None
    parent_instance_id: str | None


@dataclass(frozen=True, slots=True)
class AgentEmitter:
    """Publishes the events of one agent.

    Attributes:
        events: Where to publish them.
        run_id: The run.
        agent: The agent's role.
        instance_id: Set for workers, e.g. `worker-3`.
        parent_id: The agent that spawned a worker.
    """

    events: EventPublisher
    run_id: str
    agent: AgentName
    instance_id: str | None = None
    parent_id: str | None = None

    @contextmanager
    def working(self, task: str, *, recoverable: bool = False) -> Iterator[Self]:
        """Publish `agent_started`, then `error` if the block raises. The exception goes on.

        The block publishes its own `result` before it ends.

        Args:
            task: What the agent is about to do, for display.
            recoverable: Whether the run goes on when this agent fails.
        """
        self.events.publish(AgentStartedEvent(**self._envelope(), task=task))
        try:
            yield self
        except Exception as error:
            message = str(error) or type(error).__name__
            self.events.publish(
                ErrorEvent(**self._envelope(), message=message, recoverable=recoverable)
            )
            raise

    def progress(self, message: str, fraction: float | None = None) -> None:
        """Publish a `progress` event. `fraction` goes from 0 to 1."""
        self.events.publish(ProgressEvent(**self._envelope(), message=message, fraction=fraction))

    def tool_call(self, tool: str, arguments: Mapping[str, JsonValue]) -> None:
        """Publish a `tool_call` event."""
        self.events.publish(ToolCallEvent(**self._envelope(), tool=tool, arguments=dict(arguments)))

    def handoff(self, to_agent: AgentName, reason: str) -> None:
        """Publish a `handoff` event. Comes before the agent's `result`."""
        self.events.publish(HandoffEvent(**self._envelope(), to_agent=to_agent, reason=reason))

    def result(self, summary: str, data: Mapping[str, JsonValue]) -> None:
        """Publish the `result` event that closes the agent."""
        self.events.publish(ResultEvent(**self._envelope(), summary=summary, data=dict(data)))

    def _envelope(self) -> _Envelope:
        """Return the fields every event needs."""
        return {
            "run_id": self.run_id,
            "seq": 0,
            "timestamp": datetime.now(UTC),
            "agent": self.agent,
            "agent_instance_id": self.instance_id,
            "parent_instance_id": self.parent_id,
        }
