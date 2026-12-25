"""Starts workflow runs in the background, and saves them."""

import asyncio
import logging
import uuid
from dataclasses import dataclass
from datetime import UTC, datetime
from enum import StrEnum
from functools import lru_cache

from rag_hive.agents.context import AgentContext
from rag_hive.agents.graph import build_workflow
from rag_hive.agents.planner import ComponentChoice
from rag_hive.agents.state import WorkflowState
from rag_hive.benchmark.available import available_components
from rag_hive.chunkers.page import PageChunker
from rag_hive.config import Settings, get_settings
from rag_hive.events.bus import RunEventBus, get_event_bus
from rag_hive.events.schema import AgentEvent, ErrorEvent
from rag_hive.llm import LLMProvider, create_llm
from rag_hive.rerankers import reranker_registry
from rag_hive.retrievers import retriever_registry
from rag_hive.runs.documents import find_document
from rag_hive.runs.store import RunStore, SavedRun, fatal_error

logger = logging.getLogger(__name__)


_GRACE_SECONDS = 1.0


class UnfinishedRunError(RuntimeError):
    """The run has no results: it is still running, or it failed."""


CANCELLED = "cancelled from the dashboard"
"""Message of the last event of a cancelled run."""


class InvalidChoiceError(ValueError):
    """The components chosen for a run can't be used together, or at all."""


class TooManyRunsError(RuntimeError):
    """`Settings.max_running_runs` runs are already going on."""


class RunOverError(RuntimeError):
    """The run has ended: there is nothing to cancel."""


class RunStatus(StrEnum):
    """Where a run stands."""

    RUNNING = "running"
    FINISHED = "finished"
    FAILED = "failed"
    CANCELLED = "cancelled"


@dataclass(frozen=True, slots=True)
class RunSummary:
    """A run as listed on the dashboard."""

    run_id: str
    document_id: str
    started_at: datetime
    status: RunStatus


class RunManager:
    """Runs the workflow for the dashboard.

    The runs of this process stay in memory. The store has them all, and is read for older ones.
    """

    def __init__(
        self, settings: Settings, bus: RunEventBus, llm: LLMProvider, store: RunStore
    ) -> None:
        """Prepare to start runs.

        Args:
            settings: Where documents are, and the metrics' cut-offs.
            bus: Where the runs publish their events.
            llm: The model the agents talk to.
            store: Where runs are saved.
        """
        self._settings = settings
        self._bus = bus
        self._llm = llm
        self._store = store
        self._graph = build_workflow().compile()
        self._tasks: dict[str, asyncio.Task[WorkflowState | None]] = {}
        self._savers: set[asyncio.Task[None]] = set()
        self._cancelled: set[str] = set()

    async def start(self, document_id: str, allowed: ComponentChoice | None = None) -> str:
        """Start a run on a document and return its id, without waiting for it.

        Args:
            document_id: A corpus document or an upload.
            allowed: The components it may compare, or None for all those that can run here.

        Raises:
            UnknownDocumentError: If there is no such document.
            MissingFileError: If its PDF has not been downloaded.
            InvalidChoiceError: If `allowed` names a component that can't run here.
            TooManyRunsError: If `Settings.max_running_runs` runs are going on.
        """
        document = await asyncio.to_thread(find_document, document_id, self._settings)
        if allowed is not None:
            await asyncio.to_thread(_check_choice, allowed)
        # Nothing is awaited from here to the new task, so two requests can't both take a place.
        running = sum(not task.done() for task in self._tasks.values())
        if running >= self._settings.max_running_runs:
            msg = "another run is going on: wait for its end, or cancel it from its live map"
            raise TooManyRunsError(msg)
        run_id = uuid.uuid4().hex
        state = WorkflowState(
            run_id=run_id,
            document_id=document.id,
            pdf_path=document.path,
            pages=document.pages,
            ks=self._settings.benchmark_ks,
            token_budgets=self._settings.benchmark_token_budgets,
            golden_set=document.golden_set,
            allowed=allowed,
        )
        self._bus.open(run_id)
        task = asyncio.create_task(self._run(state))
        self._tasks[run_id] = task
        run = SavedRun(run_id=run_id, document_id=document.id, started_at=datetime.now(UTC))
        saver = asyncio.create_task(self._save(run, task))
        self._savers.add(saver)
        saver.add_done_callback(self._savers.discard)
        return run_id

    async def cancel(self, run_id: str) -> None:
        """Stop a run and wait until it has stopped.

        What already runs in a thread, such as parsing, ends on its own and is thrown away.

        Raises:
            UnknownRunError: If there is no such run.
            RunOverError: If it has ended.
        """
        task = self._tasks.get(run_id)
        if task is None:
            await asyncio.to_thread(self._store.events, run_id)
        if task is None or task.done():
            msg = "the run is already over"
            raise RunOverError(msg)
        self._cancelled.add(run_id)
        task.cancel()
        await asyncio.wait({task})

    async def runs(self) -> list[RunSummary]:
        """Return every run, latest first."""
        return [
            RunSummary(run.run_id, run.document_id, run.started_at, self._status(run, finished))
            for run, finished in await asyncio.to_thread(self._store.runs)
        ]

    async def finished(self, run_id: str) -> WorkflowState:
        """Return everything a finished run knows.

        Raises:
            UnknownRunError: If there is no such run.
            UnfinishedRunError: If it is still running, or failed.
            UnreadableRunError: If another version of RAG Hive saved it.
        """
        task = self._tasks.get(run_id)
        if task is None:
            return await asyncio.to_thread(self._saved, run_id)
        # The dashboard asks right after the last event, a moment before the task ends.
        await asyncio.wait({task}, timeout=_GRACE_SECONDS)
        if not task.done():
            msg = "the run is not finished"
            raise UnfinishedRunError(msg)
        state = task.result()
        if state is None:
            raise _failure(self._bus.last_event(run_id))
        return state

    def _saved(self, run_id: str) -> WorkflowState:
        """Return the results of a run of an earlier process. See `finished`."""
        state = self._store.state(run_id)
        if state is None:
            last = self._store.events(run_id)[-1]
            raise _failure(last)
        return state

    def _status(self, run: SavedRun, has_results: bool) -> RunStatus:  # noqa: FBT001 -- private
        """Return where a run stands. A run of an earlier process can't be running."""
        task = self._tasks.get(run.run_id)
        if task is not None and not task.done():
            return RunStatus.RUNNING
        if has_results if task is None else task.result() is not None:
            return RunStatus.FINISHED
        cancelled = run.cancelled or run.run_id in self._cancelled
        return RunStatus.CANCELLED if cancelled else RunStatus.FAILED

    async def _save(self, run: SavedRun, task: asyncio.Task[WorkflowState | None]) -> None:
        """Save a run while it goes on. A full disk must not stop it, so errors are logged."""
        try:
            await asyncio.to_thread(self._store.create, run)
            async for event in self._bus.stream(run.run_id, None):
                await asyncio.to_thread(self._store.add_event, event)
            state = await task
            if state is not None:
                await asyncio.to_thread(self._store.finish, state)
            elif run.run_id in self._cancelled:
                await asyncio.to_thread(self._store.mark_cancelled, run)
        except OSError:
            logger.exception("run %s could not be saved", run.run_id)

    async def _run(self, state: WorkflowState) -> WorkflowState | None:
        """Run the workflow, and close the run whatever happens."""
        context = AgentContext(
            llm=self._llm, events=self._bus, parsed_dir=self._settings.parsed_dir
        )
        try:
            result = await self._graph.ainvoke(
                state,
                config={"max_concurrency": self._settings.worker_concurrency},
                context=context,
            )
        except asyncio.CancelledError:
            if state.run_id not in self._cancelled:
                raise  # The backend is stopping.
            for runner in context.runners.values():
                runner.cancel()
            self._report_failure(state.run_id, CANCELLED)
            return None
        except Exception as error:
            logger.exception("run %s failed", state.run_id)
            self._report_failure(state.run_id, str(error) or type(error).__name__)
            return None
        else:
            return WorkflowState.model_validate(result)
        finally:
            self._bus.close(state.run_id)

    def _report_failure(self, run_id: str, message: str) -> None:
        """Publish the error if no agent did, so the last event always says how the run ended."""
        last = self._bus.last_event(run_id)
        if isinstance(last, ErrorEvent) and not last.recoverable:
            return
        self._bus.publish(fatal_error(run_id, last, message, datetime.now(UTC)))


def _check_choice(allowed: ComponentChoice) -> None:
    """Check that the chosen components can run here. Blocking.

    Raises:
        InvalidChoiceError: If one can't, or lacks the chunker it needs.
    """
    available = available_components()
    reasons = {(item.kind, item.name): item.reason for item in available.left_out}
    for kind, names, usable in (
        ("parser", allowed.parsers, available.parsers),
        ("chunker", allowed.chunkers, available.chunkers),
        ("retriever", allowed.retrievers, available.retrievers),
    ):
        for name in names:
            if name not in usable:
                reason = reasons.get((kind, name), "there is no such component")
                msg = f"can't use the {name} {kind}: {reason}"
                raise InvalidChoiceError(msg)
    for name in allowed.rerankers:
        problem: str | None = "there is no such component"
        if name in reranker_registry.names():
            problem = reranker_registry.get(name).missing()
        if problem is not None:
            msg = f"can't use the {name} reranker: {problem}"
            raise InvalidChoiceError(msg)
    for name in allowed.retrievers:
        needs_pages = retriever_registry.get(name).uses_page_images
        if needs_pages and PageChunker.name not in allowed.chunkers:
            msg = f"the {name} retriever needs the {PageChunker.name} chunker: switch it on too"
            raise InvalidChoiceError(msg)


def _failure(last: AgentEvent | None) -> UnfinishedRunError:
    """Return the error that says why a run failed, from its last event."""
    reason = last.message if isinstance(last, ErrorEvent) else "unknown"
    return UnfinishedRunError(f"the run failed: {reason}")


@lru_cache
def get_run_manager() -> RunManager:
    """Return the process-wide run manager. Overridden in tests."""
    settings = get_settings()
    return RunManager(settings, get_event_bus(), create_llm(settings), RunStore(settings.run_dir))
