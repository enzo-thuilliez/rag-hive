"""Starts workflow runs in the background and keeps their reports in memory."""

import asyncio
import logging
import uuid
from datetime import UTC, datetime
from functools import lru_cache

from rag_hive.agents.context import AgentContext
from rag_hive.agents.graph import build_workflow
from rag_hive.agents.reporter import Report
from rag_hive.agents.state import WorkflowState
from rag_hive.config import Settings, get_settings
from rag_hive.events.bus import RunEventBus, get_event_bus
from rag_hive.events.schema import AgentName, ErrorEvent
from rag_hive.llm import LLMProvider, create_llm
from rag_hive.runs.documents import find_document

logger = logging.getLogger(__name__)


class RunManager:
    """Runs the workflow for the dashboard. Everything is lost when the process stops."""

    def __init__(self, settings: Settings, bus: RunEventBus, llm: LLMProvider) -> None:
        """Prepare to start runs.

        Args:
            settings: Where documents are, and the metrics' cut-offs.
            bus: Where the runs publish their events.
            llm: The model the agents talk to.
        """
        self._settings = settings
        self._bus = bus
        self._llm = llm
        self._graph = build_workflow().compile()
        self._tasks: dict[str, asyncio.Task[Report | None]] = {}

    async def start(self, document_id: str) -> str:
        """Start a run on a document and return its id, without waiting for it.

        Raises:
            UnknownDocumentError: If there is no such document.
            MissingFileError: If its PDF has not been downloaded.
        """
        document = await asyncio.to_thread(find_document, document_id, self._settings)
        run_id = uuid.uuid4().hex
        state = WorkflowState(
            run_id=run_id,
            document_id=document.id,
            pdf_path=document.path,
            pages=document.pages,
            ks=self._settings.benchmark_ks,
            token_budgets=self._settings.benchmark_token_budgets,
            golden_set=document.golden_set,
        )
        self._bus.open(run_id)
        self._tasks[run_id] = asyncio.create_task(self._run(state))
        return run_id

    async def report(self, run_id: str) -> Report | None:
        """Wait for a run to end and return its report, or None if it failed.

        Raises:
            KeyError: If the run was not started here.
        """
        return await asyncio.shield(self._tasks[run_id])

    async def _run(self, state: WorkflowState) -> Report | None:
        """Run the workflow, and close the run whatever happens."""
        context = AgentContext(llm=self._llm, events=self._bus)
        try:
            result = await self._graph.ainvoke(
                state,
                config={"max_concurrency": self._settings.worker_concurrency},
                context=context,
            )
        except Exception as error:
            logger.exception("run %s failed", state.run_id)
            await self._report_failure(state.run_id, error)
            return None
        else:
            return WorkflowState.model_validate(result).report
        finally:
            self._bus.close(state.run_id)

    async def _report_failure(self, run_id: str, error: Exception) -> None:
        """Publish the error if no agent did, so the last event always says how the run ended."""
        last = self._bus.last_event(run_id)
        if isinstance(last, ErrorEvent) and not last.recoverable:
            return
        self._bus.publish(
            ErrorEvent(
                run_id=run_id,
                seq=0,
                timestamp=datetime.now(UTC),
                agent=last.agent if last else AgentName.PROFILER,
                message=str(error) or type(error).__name__,
            )
        )


@lru_cache
def get_run_manager() -> RunManager:
    """Return the process-wide run manager. Overridden in tests."""
    settings = get_settings()
    return RunManager(settings, get_event_bus(), create_llm(settings))
