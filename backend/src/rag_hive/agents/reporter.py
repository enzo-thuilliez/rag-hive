"""Reporter: the last agent. Ranks the configs and writes the summary shown on the dashboard."""

from collections.abc import Sequence
from statistics import fmean
from typing import TypedDict

from langgraph.runtime import get_runtime
from pydantic import Field

from rag_hive.agents.context import AgentContext, AgentEmitter
from rag_hive.agents.judge import ConfigScores, Scores
from rag_hive.agents.planner import Plan
from rag_hive.agents.profiler import DocumentProfile
from rag_hive.benchmark.models import PipelineConfig
from rag_hive.core.data import DataModel
from rag_hive.evaluation.ranking import is_tied, metric_names, question_values
from rag_hive.events.schema import AgentName
from rag_hive.llm import LLMMessage

_NO_METRIC = "none"
"""Ranking metric of a run without any score."""


class ReporterInput(DataModel):
    """What the Reporter reads from the workflow state."""

    run_id: str
    profile: DocumentProfile
    plan: Plan
    scores: Scores


class RankedConfig(DataModel):
    """One config's place in the ranking."""

    rank: int = Field(ge=1)
    config: PipelineConfig
    scores: ConfigScores
    tied_with_best: bool = Field(
        default=False,
        description="The questions asked cannot separate this config from the first one.",
    )


class Report(DataModel):
    """Final result of a run."""

    run_id: str
    primary_metric: str = Field(
        description="Metric the ranking sorts on, e.g. `recall@2000 tokens`."
    )
    ranking: list[RankedConfig] = Field(description="Best first; failed configs last.")
    summary: str = Field(description="Short prose explanation of the result.")


class ReporterUpdate(TypedDict):
    """State keys the Reporter node writes."""

    report: Report


async def run_reporter(inp: ReporterInput, context: AgentContext) -> Report:
    """Rank configs by the primary metric and summarize why the best ones win.

    The ranking comes from the scores alone; the LLM only writes `summary`. A config is tied with
    the best one when the 95% interval of a paired bootstrap over their per-question scores
    includes zero.

    If the LLM fails, the summary states the ranking in plain sentences instead: the scores are
    not lost for a missing paragraph.
    """
    emitter = AgentEmitter(context.events, inp.run_id, AgentName.REPORTER)
    with emitter.working("Rank the pipelines") as emit:
        metric, ranking = _rank(inp)
        facts = _facts(metric, ranking)
        summary = facts
        if ranking[0].scores.retrieval is not None:
            emit.progress("Writing the summary", 0.5)
            try:
                reply = await context.llm.complete(_messages(inp.profile, facts))
                summary = reply.text.strip() or facts
            except Exception as error:  # noqa: BLE001 -- the ranking is worth more than the prose
                emit.progress(f"The LLM could not write the summary: {error}")
        report = Report(run_id=inp.run_id, primary_metric=metric, ranking=ranking, summary=summary)
        best = ranking[0]
        emit.result(
            facts.splitlines()[0],
            {
                "primaryMetric": metric,
                "bestConfigId": best.config.id if best.scores.retrieval else None,
                "tiedWithBest": sum(entry.tied_with_best for entry in ranking),
            },
        )
    return report


async def reporter_node(state: ReporterInput) -> ReporterUpdate:
    """LangGraph node: build the report and store `report`."""
    context = get_runtime(AgentContext).context
    return {"report": await run_reporter(state, context)}


def _rank(inp: ReporterInput) -> tuple[str, list[RankedConfig]]:
    """Return the ranking metric and every config of the plan, best first and unscored last."""
    by_id = {scores.config_id: scores for scores in inp.scores.configs}
    metric = next(
        (metric_names(item.retrieval)[0] for item in by_id.values() if item.retrieval), _NO_METRIC
    )
    scored: list[tuple[PipelineConfig, ConfigScores, list[float]]] = []
    unscored: list[tuple[PipelineConfig, ConfigScores, list[float]]] = []
    for config in inp.plan.configs:
        scores = by_id.get(config.id) or ConfigScores(config_id=config.id, error="never ran")
        if scores.retrieval is None:
            unscored.append((config, scores, []))
        else:
            scored.append((config, scores, question_values(scores.retrieval, metric)))
    scored.sort(key=lambda entry: -fmean(entry[2]))
    return metric, [
        RankedConfig(
            rank=rank,
            config=config,
            scores=scores,
            tied_with_best=rank > 1 and bool(values) and is_tied(scored[0][2], values),
        )
        for rank, (config, scores, values) in enumerate([*scored, *unscored], start=1)
    ]


def _facts(metric: str, ranking: Sequence[RankedConfig]) -> str:
    """Describe the ranking in plain sentences, from the scores alone."""
    best = ranking[0]
    failed = [entry for entry in ranking if entry.scores.error is not None]
    if best.scores.retrieval is None:
        reason = best.scores.error or "no question can be answered from the document"
        return f"No pipeline could be scored: {reason}."
    score = fmean(question_values(best.scores.retrieval, metric))
    count = best.scores.retrieval.question_count
    lines = [f"Best: {_name(best.config)}, with {metric} at {score:.2f} over {count} questions."]
    tied = [_name(entry.config) for entry in ranking if entry.tied_with_best]
    if tied:
        lines.append(f"These questions cannot separate it from: {'; '.join(tied)}.")
    for entry in ranking[1:]:
        if entry.scores.retrieval is not None:
            value = fmean(question_values(entry.scores.retrieval, metric))
            lines.append(f"{entry.rank}. {_name(entry.config)}: {value:.2f}")
    if failed:
        lines.append(f"Failed: {'; '.join(_name(entry.config) for entry in failed)}.")
    return "\n".join(lines)


def _name(config: PipelineConfig) -> str:
    """Name a pipeline by its components."""
    parts = [config.parser, config.chunker, config.embedder, config.retriever]
    return " / ".join(part for part in parts if part)


def _messages(profile: DocumentProfile, facts: str) -> list[LLMMessage]:
    """Ask for a summary of the facts."""
    return [
        LLMMessage(
            role="system",
            content="Summarize a benchmark of retrieval pipelines for the person who will choose "
            "one, in three short sentences: which to use, how sure the result is, and what in the "
            "document may explain it. Use only the facts given and copy numbers exactly. If "
            "pipelines are tied, say that the benchmark cannot choose between them.",
        ),
        LLMMessage(
            role="user", content=f"{facts}\n\nDocument profile:\n{profile.model_dump_json()}"
        ),
    ]
