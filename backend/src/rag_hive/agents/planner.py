"""Planner: picks the grid of pipeline configs to benchmark, from registered components only."""

from typing import Self, TypedDict

from pydantic import Field, JsonValue, model_validator

from rag_hive.agents.profiler import DocumentProfile
from rag_hive.core.data import DataModel


class PipelineConfig(DataModel):
    """One pipeline to benchmark: a registered component name and options per stage.

    Every name is a key of its registry (`parser_registry`...), and every options mapping is
    validated by that component's `config_model` when the Worker builds it.
    """

    id: str = Field(description="Unique within the run, e.g. `cfg-3`; workers report under it.")
    parser: str
    chunker: str
    embedder: str | None = Field(
        default=None, description="None when the retriever does not use embeddings, e.g. BM25."
    )
    retriever: str
    parser_options: dict[str, JsonValue] = Field(default_factory=dict)
    chunker_options: dict[str, JsonValue] = Field(default_factory=dict)
    embedder_options: dict[str, JsonValue] = Field(default_factory=dict)
    retriever_options: dict[str, JsonValue] = Field(default_factory=dict)


class PlannerInput(DataModel):
    """What the Planner reads from the workflow state."""

    run_id: str
    profile: DocumentProfile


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


class PlannerUpdate(TypedDict):
    """State keys the Planner node writes."""

    plan: Plan


async def run_planner(inp: PlannerInput) -> Plan:
    """Choose pipeline configs suited to the profile (e.g. an OCR parser for scanned pages).

    Proposes only names registered in the component registries (AGENTS.md principle 1).
    """
    raise NotImplementedError


async def planner_node(state: PlannerInput) -> PlannerUpdate:
    """LangGraph node: plan the configs from the state's `profile` and store `plan`."""
    raise NotImplementedError
