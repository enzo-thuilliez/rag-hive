from pathlib import Path

import pytest
from langgraph.graph import START, StateGraph

from rag_hive.agents.context import AgentContext
from rag_hive.agents.profiler import (
    DocumentProfile,
    ProfilerInput,
    _Language,
    profiler_node,
    run_profiler,
)
from rag_hive.agents.state import WorkflowState
from rag_hive.events.schema import ErrorEvent, HandoffEvent
from tests.documents import line, text_at, write_pdf
from tests.fakes import RUN_ID, FakeLLM, fake_context, published, types

pytestmark = pytest.mark.anyio

ENGLISH = _Language(language="en")


def two_columns(top: int) -> str:
    return text_at(10, top, "one two three four") + "\n" + text_at(190, top, "five six seven")


def paragraph() -> list[str]:
    return [text_at(20, 40 + 20 * n, "A line of plain text across the page") for n in range(6)]


def table() -> list[str]:
    rules = [line(20, y, 220, y) for y in (100, 130, 160)]
    rules += [line(x, 100, x, 160) for x in (20, 120, 220)]
    cells = [text_at(x, y, "cell") for x in (30, 130) for y in (120, 150)]
    return rules + cells


async def profile(path: Path, pages: list[int] | None = None) -> DocumentProfile:
    context, _ = fake_context(ENGLISH)
    return await run_profiler(ProfilerInput(run_id=RUN_ID, pdf_path=path, pages=pages), context)


async def test_measures_the_document_and_reports_each_step(tmp_path: Path) -> None:
    path = write_pdf(tmp_path / "doc.pdf", [paragraph(), paragraph()])
    context, bus = fake_context(ENGLISH)

    result = await run_profiler(ProfilerInput(run_id=RUN_ID, pdf_path=path), context)

    assert result.pages == 2
    assert result.language == "en"
    assert result.chars_per_page > 200
    assert not any(present for _, present in result.properties)
    assert isinstance(context.llm, FakeLLM)
    assert "plain text" in context.llm.prompts[0]
    events = await published(bus)
    assert types(events) == ["agent_started", "tool_call", "progress", "handoff", "result"]
    assert isinstance(events[3], HandoffEvent)
    assert events[3].to_agent == "planner"


async def test_finds_ruled_tables(tmp_path: Path) -> None:
    result = await profile(write_pdf(tmp_path / "doc.pdf", [paragraph(), table()]))

    assert result.properties.tables
    assert not result.properties.multi_column


async def test_a_gap_on_most_pages_makes_columns_on_a_few_a_table(tmp_path: Path) -> None:
    columns = [two_columns(40 + 20 * n) for n in range(6)]

    everywhere = await profile(write_pdf(tmp_path / "a.pdf", [columns, columns]))
    once = await profile(write_pdf(tmp_path / "b.pdf", [columns, paragraph(), paragraph()]))

    assert (everywhere.properties.multi_column, everywhere.properties.tables) == (True, False)
    assert (once.properties.multi_column, once.properties.tables) == (False, True)


async def test_only_the_selected_pages_count(tmp_path: Path) -> None:
    path = write_pdf(tmp_path / "doc.pdf", [table(), paragraph(), paragraph()])

    result = await profile(path, [2, 3])

    assert result.pages == 2
    assert not result.properties.tables


async def test_without_text_the_llm_is_not_asked(tmp_path: Path) -> None:
    context, _ = fake_context()
    path = write_pdf(tmp_path / "doc.pdf", [[]])

    result = await run_profiler(ProfilerInput(run_id=RUN_ID, pdf_path=path), context)

    assert result.chars_per_page == 0
    assert "OCR" in result.notes


async def test_a_failure_is_an_event_with_the_reason(tmp_path: Path) -> None:
    path = write_pdf(tmp_path / "doc.pdf", [paragraph()])
    context, bus = fake_context(RuntimeError("Ollama is not running"))

    with pytest.raises(RuntimeError):
        await run_profiler(ProfilerInput(run_id=RUN_ID, pdf_path=path), context)

    last = (await published(bus))[-1]
    assert isinstance(last, ErrorEvent)
    assert (last.message, last.recoverable) == ("Ollama is not running", False)


async def test_node_gets_its_context_from_the_graph(tmp_path: Path) -> None:
    path = write_pdf(tmp_path / "doc.pdf", [paragraph()])
    context, _ = fake_context(ENGLISH)
    graph = StateGraph(WorkflowState, context_schema=AgentContext)
    graph.add_node("profiler", profiler_node, input_schema=ProfilerInput)
    graph.add_edge(START, "profiler")
    state = WorkflowState(
        run_id=RUN_ID, document_id="doc", pdf_path=path, ks=[1], token_budgets=[100]
    )

    updates = [
        update
        async for update in graph.compile().astream(state, context=context, stream_mode="updates")
    ]

    assert list(updates[0]["profiler"]) == ["profile"]
