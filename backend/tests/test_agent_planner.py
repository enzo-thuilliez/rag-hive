import pytest
from pydantic import ValidationError

from rag_hive.agents.planner import (
    ComponentChoice,
    PlannerInput,
    _Choice,
    planner_node,
    run_planner,
)
from rag_hive.agents.profiler import DocumentProfile
from rag_hive.chunkers import chunker_registry
from rag_hive.corpus.models import DocumentProperties
from rag_hive.events.schema import ErrorEvent, ProgressEvent
from tests.fakes import RUN_ID, FakeLLM, fake_context, published, types

pytestmark = pytest.mark.anyio

INPUT = PlannerInput(
    run_id=RUN_ID,
    profile=DocumentProfile(
        pages=12,
        language="en",
        chars_per_page=1800,
        properties=DocumentProperties(
            tables=True, images=False, multi_column=False, scanned=False, formulas=False
        ),
    ),
)


def choice(**names: list[str]) -> _Choice:
    chosen = {"parsers": ["pypdf"], "chunkers": ["fixed"], "retrievers": ["bm25"], **names}
    return _Choice.model_validate({**chosen, "rationale": "Plain text."})


async def test_runs_every_combination_of_the_chosen_components() -> None:
    context, bus = fake_context(choice(chunkers=["fixed", "recursive"], retrievers=["dense"]))

    plan = await run_planner(INPUT, context)

    assert [(c.parser, c.chunker, c.embedder, c.retriever) for c in plan.configs] == [
        ("pypdf", "fixed", "sentence-transformers", "dense"),
        ("pypdf", "recursive", "sentence-transformers", "dense"),
    ]
    assert plan.rationale == "Plain text."
    events = await published(bus)
    assert types(events) == ["agent_started", "handoff", "result"]


async def test_the_llm_sees_the_profile_and_the_components() -> None:
    context, _ = fake_context(choice())

    await run_planner(INPUT, context)

    assert isinstance(context.llm, FakeLLM)
    prompt = context.llm.prompts[0]
    assert '"tables": true' in prompt
    assert all(f"- {name}: " in prompt for name in chunker_registry.names())


async def test_unregistered_names_never_reach_the_plan() -> None:
    context, bus = fake_context(choice(parsers=["pypdf", "magic", "pypdf"], chunkers=["nope"]))

    plan = await run_planner(INPUT, context)

    assert {config.parser for config in plan.configs} == {"pypdf"}
    assert {config.chunker for config in plan.configs} == set(chunker_registry.names())
    notes = [e.message for e in await published(bus) if isinstance(e, ProgressEvent)]
    assert notes == [
        "Ignored parsers outside the choice: magic",
        "Ignored chunkers outside the choice: nope",
        "No usable chunker was proposed, so all of them will run",
    ]


async def test_only_offers_what_can_run(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr("rag_hive.core.component.find_spec", lambda _name: None)
    context, bus = fake_context(choice(parsers=["docling"], retrievers=["dense", "bm25"]))

    plan = await run_planner(INPUT, context)

    assert {config.parser for config in plan.configs} == {"pdfplumber", "pypdf"}
    assert {config.retriever for config in plan.configs} == {"bm25"}
    assert isinstance(context.llm, FakeLLM)
    assert "- docling: " not in context.llm.prompts[0]
    assert "- dense: " not in context.llm.prompts[0]
    first = next(event for event in await published(bus) if isinstance(event, ProgressEvent))
    assert "docling parser (run `uv sync --extra docling`)" in first.message


async def test_stays_within_the_components_switched_on() -> None:
    allowed = ComponentChoice(parsers=["pypdf"], chunkers=["fixed", "page"], retrievers=["bm25"])
    context, _ = fake_context(choice(parsers=["pdfplumber"], chunkers=["page", "recursive"]))

    plan = await run_planner(INPUT.model_copy(update={"allowed": allowed}), context)

    assert [config.components for config in plan.configs] == [["pypdf", "page", "bm25"]]
    assert isinstance(context.llm, FakeLLM)
    assert "- recursive: " not in context.llm.prompts[0]


async def test_a_failure_is_an_event_with_the_reason() -> None:
    with pytest.raises(ValidationError) as invalid:
        _Choice.model_validate({})
    context, bus = fake_context(invalid.value)

    with pytest.raises(ValidationError):
        await run_planner(INPUT, context)

    last = (await published(bus))[-1]
    assert isinstance(last, ErrorEvent)
    assert "rationale" in last.message


async def test_node_needs_a_graph() -> None:
    with pytest.raises(RuntimeError):
        await planner_node(INPUT)
