"""Run endpoints: starting a run, its live event stream, its results and the workflow graph."""

import asyncio
from typing import Annotated

from fastapi import APIRouter, Depends, Header, HTTPException, Query, status
from fastapi.responses import StreamingResponse
from pydantic import AwareDatetime, Field

from rag_hive.agents.graph import build_run_graph
from rag_hive.agents.planner import ComponentChoice
from rag_hive.agents.state import WorkflowState
from rag_hive.agents.topology import RunGraph
from rag_hive.config import Settings, get_settings
from rag_hive.core.wire import WireModel
from rag_hive.evaluation.golden import QuestionType
from rag_hive.evaluation.ranking import UnknownMetricError
from rag_hive.events.bus import UnknownRunError
from rag_hive.events.source import RunEventSource
from rag_hive.events.sse import sse_frames
from rag_hive.runs.documents import MissingFileError, UnknownDocumentError
from rag_hive.runs.manager import (
    InvalidChoiceError,
    RunManager,
    RunOverError,
    RunStatus,
    TooManyRunsError,
    UnfinishedRunError,
    get_run_manager,
)
from rag_hive.runs.questions import QuestionDetail, UnknownQuestionError, question_detail
from rag_hive.runs.results import RunResults, build_results
from rag_hive.runs.source import get_event_source
from rag_hive.runs.store import UnreadableRunError

router = APIRouter(prefix="/runs", tags=["runs"])


class ChosenComponents(WireModel):
    """The components switched on in the grid. The embedder comes from `Settings`."""

    parsers: list[str] = Field(min_length=1)
    chunkers: list[str] = Field(min_length=1)
    retrievers: list[str] = Field(min_length=1)
    rerankers: list[str] = Field(
        default_factory=list, description="Each pipeline runs without, then with each of these."
    )


class StartRunRequest(WireModel):
    """Body of `POST /api/runs`."""

    document_id: str = Field(description="A corpus document or an uploaded PDF.")
    components: ChosenComponents | None = Field(
        default=None,
        description="What the Planner may choose from. None: everything that can run here.",
    )


class StartRunResponse(WireModel):
    """What `POST /api/runs` returns."""

    run_id: str = Field(description="Stream the run's events with this id.")


@router.post("", status_code=status.HTTP_202_ACCEPTED)
async def start_run(
    body: StartRunRequest, manager: Annotated[RunManager, Depends(get_run_manager)]
) -> StartRunResponse:
    """Start the workflow on a document, in the background.

    Raises:
        HTTPException: 404 if there is no such document, 409 if its PDF is not downloaded or
            too many runs are going on, 422 if a chosen component can't be used.
    """
    try:
        chosen = body.components
        allowed = ComponentChoice.model_validate(chosen.model_dump()) if chosen else None
        return StartRunResponse(run_id=await manager.start(body.document_id, allowed))
    except UnknownDocumentError as error:
        raise HTTPException(status.HTTP_404_NOT_FOUND, str(error)) from error
    except InvalidChoiceError as error:
        raise HTTPException(status.HTTP_422_UNPROCESSABLE_CONTENT, str(error)) from error
    except (MissingFileError, TooManyRunsError) as error:
        raise HTTPException(status.HTTP_409_CONFLICT, str(error)) from error


@router.post("/{run_id}/cancel", status_code=status.HTTP_204_NO_CONTENT)
async def cancel_run(run_id: str, manager: Annotated[RunManager, Depends(get_run_manager)]) -> None:
    """Stop a run. Its last event is then an `error` that says so.

    Raises:
        HTTPException: 404 if there is no such run, 409 if it is over.
    """
    try:
        await manager.cancel(run_id)
    except UnknownRunError as error:
        raise HTTPException(status.HTTP_404_NOT_FOUND, str(error)) from error
    except RunOverError as error:
        raise HTTPException(status.HTTP_409_CONFLICT, str(error)) from error


class RunItem(WireModel):
    """One run, on this backend or saved by an earlier one."""

    run_id: str
    document_id: str
    started_at: AwareDatetime
    status: RunStatus


class RunsResponse(WireModel):
    """Body of `GET /api/runs`."""

    runs: list[RunItem] = Field(description="Latest first.")


@router.get("")
async def list_runs(manager: Annotated[RunManager, Depends(get_run_manager)]) -> RunsResponse:
    """List every run, including those saved before the backend restarted."""
    return RunsResponse(
        runs=[
            RunItem(
                run_id=run.run_id,
                document_id=run.document_id,
                started_at=run.started_at,
                status=run.status,
            )
            for run in await manager.runs()
        ]
    )


def parse_last_event_id(
    last_event_id: Annotated[str | None, Header(alias="Last-Event-ID")] = None,
) -> int | None:
    """Read the SSE `Last-Event-ID` header as the last `seq` the client received.

    Raises:
        HTTPException: 400 if the header is present but not a non-negative integer.
    """
    if last_event_id is None:
        return None
    try:
        seq = int(last_event_id)
    except ValueError:
        seq = -1
    if seq < 0:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Last-Event-ID must be a non-negative integer event seq",
        )
    return seq


@router.get(
    "/{run_id}/events",
    response_class=StreamingResponse,
    responses={
        200: {"content": {"text/event-stream": {}}},
        404: {"description": "No such run"},
    },
)
async def stream_run_events(
    run_id: str,
    after_seq: Annotated[int | None, Depends(parse_last_event_id)],
    source: Annotated[RunEventSource, Depends(get_event_source)],
    settings: Annotated[Settings, Depends(get_settings)],
) -> StreamingResponse:
    """Stream the run's agent events as SSE, resuming after `Last-Event-ID` when sent.

    A comment line is sent when nothing happens for a while, so proxies keep the stream open.
    The stream ends after the run's last event.

    Raises:
        HTTPException: 404 if there is no such run.
    """
    try:
        # An older run is read from the disk.
        events = await asyncio.to_thread(source.stream, run_id, after_seq)
    except UnknownRunError as error:
        raise HTTPException(status.HTTP_404_NOT_FOUND, str(error)) from error

    fresh = (event async for event in events if after_seq is None or event.seq > after_seq)
    return StreamingResponse(
        sse_frames(fresh, settings.sse_keepalive_seconds),
        media_type="text/event-stream",
        headers={"Cache-Control": "no-cache", "X-Accel-Buffering": "no"},
    )


@router.get("/{run_id}/results")
async def get_run_results(
    run_id: str,
    manager: Annotated[RunManager, Depends(get_run_manager)],
    metric: Annotated[str | None, Query(description="One of `metrics`.")] = None,
    question_type: Annotated[QuestionType | None, Query(alias="questionType")] = None,
) -> RunResults:
    """Rank the pipelines of a finished run, on the Reporter's metric unless told otherwise.

    Raises:
        HTTPException: 404 if there is no such run, 409 if it is running or failed, 422 if it has
            no such metric.
    """
    state = await _finished(manager, run_id)
    try:
        return await asyncio.to_thread(build_results, state, metric, question_type)
    except UnknownMetricError as error:
        raise HTTPException(status.HTTP_422_UNPROCESSABLE_CONTENT, str(error)) from error


@router.get("/{run_id}/questions/{question_id}")
async def get_run_question(
    run_id: str, question_id: str, manager: Annotated[RunManager, Depends(get_run_manager)]
) -> QuestionDetail:
    """Return a question's passages and what each pipeline retrieved for it.

    Raises:
        HTTPException: 404 if there is no such run or question, 409 if the run is not finished.
    """
    state = await _finished(manager, run_id)
    try:
        return await asyncio.to_thread(question_detail, state, question_id)
    except UnknownQuestionError as error:
        raise HTTPException(status.HTTP_404_NOT_FOUND, str(error)) from error


async def _finished(manager: RunManager, run_id: str) -> WorkflowState:
    """Return the state of a finished run, or the HTTP error that says why there is none."""
    try:
        return await manager.finished(run_id)
    except UnknownRunError as error:
        raise HTTPException(status.HTTP_404_NOT_FOUND, str(error)) from error
    except (UnfinishedRunError, UnreadableRunError) as error:
        raise HTTPException(status.HTTP_409_CONFLICT, str(error)) from error


@router.get("/{run_id}/graph")
async def get_run_graph(run_id: str) -> RunGraph:
    """Return the nodes and edges of the run's agent workflow."""
    return build_run_graph(run_id)
