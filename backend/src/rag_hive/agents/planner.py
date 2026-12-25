"""Planner: picks the grid of pipeline configs to benchmark, from registered components only."""

import asyncio
from collections.abc import Sequence
from typing import Self, TypedDict

from langgraph.runtime import get_runtime
from pydantic import Field, model_validator

from rag_hive.agents.context import AgentContext, AgentEmitter
from rag_hive.agents.profiler import DocumentProfile
from rag_hive.benchmark.available import AvailableComponents, available_components
from rag_hive.benchmark.grid import build_grid
from rag_hive.benchmark.models import PipelineConfig
from rag_hive.chunkers import chunker_registry
from rag_hive.config import get_settings
from rag_hive.core.component import summary
from rag_hive.core.data import DataModel
from rag_hive.events.schema import AgentName
from rag_hive.llm import LLMMessage
from rag_hive.parsers import parser_registry
from rag_hive.retrievers import retriever_registry


class ComponentChoice(DataModel):
    """The components a person switched on for a run."""

    parsers: list[str] = Field(min_length=1)
    chunkers: list[str] = Field(min_length=1)
    retrievers: list[str] = Field(min_length=1)
    rerankers: list[str] = Field(
        default_factory=list,
        description="Each pipeline also runs with each of these. None are used unless asked for.",
    )


class PlannerInput(DataModel):
    """What the Planner reads from the workflow state."""

    run_id: str
    profile: DocumentProfile
    allowed: ComponentChoice | None = Field(
        default=None, description="What the plan may use. None: everything that can run here."
    )


class Plan(DataModel):
    """The configs to run and why they were chosen."""

    configs: list[PipelineConfig] = Field(min_length=1)
    rationale: str = Field(description="Why this grid fits the profile, for the dashboard.")

    @model_validator(mode="after")
    def _check_unique_ids(self) -> Self:
        """Workers report under their config's id, so two configs cannot share one."""
        ids = [config.id for config in self.configs]
        repeated = sorted({config_id for config_id in ids if ids.count(config_id) > 1})
        if repeated:
            msg = f"config ids must be unique, repeated: {', '.join(repeated)}"
            raise ValueError(msg)
        return self


class _Choice(DataModel):
    """The LLM's answer."""

    parsers: list[str]
    chunkers: list[str]
    retrievers: list[str]
    rationale: str = Field(min_length=1)


class PlannerUpdate(TypedDict):
    """State keys the Planner node writes."""

    plan: Plan


async def run_planner(inp: PlannerInput, context: AgentContext) -> Plan:
    """Choose pipeline configs suited to the profile (e.g. an OCR parser for scanned pages).

    The LLM chooses among the registered components that can run here, and every combination of
    them runs, with default options. Other names are left out (AGENTS.md principle 1). Vectors
    come from `Settings.embedding_provider`. When someone switched components on for this run, the
    LLM only sees those. Rerankers are not its choice: each pipeline runs without one, then with
    each reranker switched on.
    """
    emitter = AgentEmitter(context.events, inp.run_id, AgentName.PLANNER)
    with emitter.working("Choose the pipelines to benchmark") as emit:
        available = await asyncio.to_thread(available_components)
        embedder = get_settings().embedding_provider
        retrievers = _retrievers(available, embedder)
        parsers, chunkers = available.parsers, available.chunkers
        if inp.allowed is not None:
            parsers = [name for name in parsers if name in inp.allowed.parsers]
            chunkers = [name for name in chunkers if name in inp.allowed.chunkers]
            retrievers = [name for name in retrievers if name in inp.allowed.retrievers]
        elif available.left_out:
            emit.progress(f"Can't run here: {'; '.join(map(str, available.left_out))}")
        choice = await context.llm.complete_structured(
            _messages(inp.profile, parsers, chunkers, retrievers), _Choice
        )
        parsers = _usable("parser", choice.parsers, parsers, emit)
        chunkers = _usable("chunker", choice.chunkers, chunkers, emit)
        chosen = _usable("retriever", choice.retrievers, retrievers, emit)
        rerankers = [None, *(inp.allowed.rerankers if inp.allowed else [])]
        configs = build_grid(parsers, chunkers, [embedder], chosen, rerankers)
        plan = Plan(configs=configs, rationale=choice.rationale)
        emit.handoff(AgentName.QA_GENERATOR, "The pipelines are chosen")
        emit.result(f"{len(configs)} pipelines to run", plan.model_dump(mode="json"))
    return plan


async def planner_node(state: PlannerInput) -> PlannerUpdate:
    """LangGraph node: plan the configs from the state's `profile` and store `plan`."""
    context = get_runtime(AgentContext).context
    return {"plan": await run_planner(state, context)}


def _retrievers(available: AvailableComponents, embedder: str) -> list[str]:
    """Return the retrievers that can run with the embedder set in `Settings`."""
    return [
        name
        for name in available.retrievers
        if embedder in available.embedders or not retriever_registry.get(name).uses_embeddings
    ]


def _usable(
    kind: str, names: Sequence[str], available: Sequence[str], emit: AgentEmitter
) -> list[str]:
    """Keep the names that can run, or take all those that can if none is.

    What was left out is published, so the dashboard shows it.
    """
    known = [name for name in dict.fromkeys(names) if name in available]
    others = [name for name in names if name not in available]
    if others:
        emit.progress(f"Ignored {kind}s outside the choice: {', '.join(others)}")
    if not known:
        emit.progress(f"No usable {kind} was proposed, so all of them will run")
    return known or list(available)


def _messages(
    profile: DocumentProfile,
    parsers: Sequence[str],
    chunkers: Sequence[str],
    retrievers: Sequence[str],
) -> list[LLMMessage]:
    """Describe the document and the components that can run."""
    components = "\n".join(
        f"{kind}:\n" + "\n".join(f"- {name}: {summary(registry.get(name))}" for name in names)
        for kind, registry, names in (
            ("parsers", parser_registry, parsers),
            ("chunkers", chunker_registry, chunkers),
            ("retrievers", retriever_registry, retrievers),
        )
    )
    return [
        LLMMessage(
            role="system",
            content="You plan a benchmark of retrieval pipelines on one document. Choose the "
            "parsers, chunkers and retrievers worth comparing, only from the list, by exact "
            "name. Every combination will run, so leave out what clearly does not fit the "
            "document, but keep at least two options where you are unsure. Explain the choice "
            "in two or three plain sentences.",
        ),
        LLMMessage(
            role="user",
            content=f"Document profile:\n{profile.model_dump_json(indent=2)}\n\n{components}",
        ),
    ]
