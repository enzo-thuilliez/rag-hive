import asyncio
from pathlib import Path

import pytest

from rag_hive.agents.graph import fan_out_workers
from rag_hive.agents.planner import Plan
from rag_hive.agents.qa_generator import QuestionSet
from rag_hive.agents.state import WorkflowState
from rag_hive.agents.worker import WorkerInput, run_worker
from rag_hive.benchmark.models import PipelineConfig
from rag_hive.evaluation.golden import ExpectedPassage, GoldenQuestion
from rag_hive.events.schema import ErrorEvent, ProgressEvent
from tests.documents import text_at, write_pdf
from tests.fakes import RUN_ID, fake_context, published, types

pytestmark = pytest.mark.anyio

QUESTION = GoldenQuestion(
    id="fee",
    document_id="doc",
    question="What is the fee?",
    answer="0.35 percent",
    type="factual",
    difficulty="easy",
    expected_passages=[ExpectedPassage(page=1, text="The fee is 0.35 percent")],
)


@pytest.fixture
def pdf(tmp_path: Path) -> Path:
    pages = [[text_at(20, 40, "The fee is 0.35 percent")], [text_at(20, 40, "Contact us")]]
    return write_pdf(tmp_path / "doc.pdf", pages)


def config(number: int = 1, chunker: str = "fixed") -> PipelineConfig:
    return PipelineConfig(id=f"cfg-{number}", parser="pypdf", chunker=chunker, retriever="bm25")


def task(pdf: Path, pipeline: PipelineConfig, worker_id: str = "worker-1") -> WorkerInput:
    return WorkerInput(
        run_id=RUN_ID,
        worker_id=worker_id,
        config=pipeline,
        pdf_path=pdf,
        questions=[QUESTION],
        top_k=3,
        min_tokens=50,
    )


async def test_runs_the_pipeline_and_reports_it(pdf: Path) -> None:
    context, bus = fake_context()

    output = await run_worker(task(pdf, config()), context)

    assert output.error is None
    assert output.config_id == "cfg-1"
    assert "0.35" in output.retrievals[0].hits[0].chunk.text
    events = await published(bus)
    assert types(events) == [
        "agent_started",
        *["tool_call"] * 3,
        *["progress"] * 4,
        "handoff",
        "result",
    ]
    steps = [event.message for event in events if isinstance(event, ProgressEvent)]
    assert steps == ["Parsing", "Chunking", "Indexing", "Searching"]
    assert {event.agent_instance_id for event in events} == {"worker-1"}
    assert {event.parent_instance_id for event in events} == {"qa_generator"}


async def test_a_failing_worker_reports_and_the_others_go_on(pdf: Path) -> None:
    context, bus = fake_context()

    failed, succeeded = await asyncio.gather(
        run_worker(task(pdf, config(1, "nope")), context),
        run_worker(task(pdf, config(2), "worker-2"), context),
    )

    assert "unknown chunker 'nope'" in (failed.error or "")
    assert succeeded.error is None
    (error,) = [event for event in await published(bus) if isinstance(event, ErrorEvent)]
    assert error.recoverable
    assert error.agent_instance_id == "worker-1"
    assert error.message == failed.error


async def test_workers_of_a_run_share_their_runner(pdf: Path) -> None:
    context, _ = fake_context()

    assert context.runner(pdf, None) is context.runner(pdf, None)
    assert context.runner(pdf, [1]) is not context.runner(pdf, None)


async def test_fan_out_sends_one_task_per_config(pdf: Path) -> None:
    state = WorkflowState(
        run_id=RUN_ID,
        document_id="doc",
        pdf_path=pdf,
        pages=[1],
        ks=[1, 10],
        token_budgets=[500, 2000],
        plan=Plan(configs=[config(1), config(2)], rationale="Both."),
        question_set=QuestionSet(questions=[QUESTION], source="golden"),
    )

    sends = fan_out_workers(state)

    assert [send.node for send in sends] == ["worker", "worker"]
    assert [send.arg.worker_id for send in sends] == ["worker-1", "worker-2"]
    assert [send.arg.config.id for send in sends] == ["cfg-1", "cfg-2"]
    assert (sends[0].arg.top_k, sends[0].arg.min_tokens, sends[0].arg.pages) == (10, 2000, [1])
    with pytest.raises(ValueError, match="after the Planner"):
        fan_out_workers(state.model_copy(update={"plan": None}))
