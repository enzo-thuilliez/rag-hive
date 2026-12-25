"""What the dashboard shows of a finished run, ranked on the metric and questions it asks for."""

from pydantic import Field

from rag_hive.agents.qa_generator import QuestionSource
from rag_hive.agents.state import WorkflowState
from rag_hive.core.wire import WireModel
from rag_hive.evaluation.golden import QuestionType
from rag_hive.evaluation.metrics.retrieval import RetrievalScores
from rag_hive.evaluation.ranking import (
    UnknownMetricError,
    metric_names,
    question_values,
    rank_configs,
)


class ResultQuestion(WireModel):
    """A question the pipelines were scored on."""

    id: str
    text: str
    type: QuestionType


class ResultPipeline(WireModel):
    """The components of a pipeline."""

    id: str
    parser: str
    chunker: str
    embedder: str | None
    retriever: str
    reranker: str | None


class PipelineResult(WireModel):
    """One pipeline's place in the ranking."""

    pipeline: ResultPipeline
    score: float | None = Field(description="Mean of `values`. None if it could not be scored.")
    values: list[float] = Field(description="The metric for each of `RunResults.questions`.")
    tied_with_best: bool = Field(
        description="The questions asked cannot separate it from the first pipeline."
    )
    error: str | None = Field(description="Why it failed, None if it ran.")
    index_seconds: float = Field(description="From the PDF to a searchable index.")
    query_ms: float = Field(description="Mean time to search for one question.")


class RunResults(WireModel):
    """Body of `GET /api/runs/{run_id}/results`."""

    document_id: str
    question_source: QuestionSource = Field(
        description="`golden`: reviewed by a person. `generated`: written by the LLM."
    )
    summary: str = Field(description="The Reporter's text.")
    metric: str = Field(description="What `ranking` sorts on, one of `metrics`.")
    metrics: list[str]
    question_types: list[QuestionType] = Field(description="Those with a question to score.")
    questions: list[ResultQuestion]
    ranking: list[PipelineResult] = Field(description="Best first; pipelines without score last.")


def build_results(
    state: WorkflowState, metric: str | None = None, question_type: QuestionType | None = None
) -> RunResults:
    """Rank the pipelines of a finished run.

    Args:
        state: The state the workflow ended with.
        metric: What to rank on. None: the Reporter's metric.
        question_type: Count only these questions. None: all of them.

    Raises:
        UnknownMetricError: If the run has no such metric.
        ValueError: If the run did not finish.
    """
    if not (state.plan and state.question_set and state.scores and state.report):
        msg = f"run {state.run_id} did not finish"
        raise ValueError(msg)
    scores = {
        config.config_id: config.retrieval
        for config in state.scores.configs
        if config.retrieval is not None
    }
    metrics = metric_names(next(iter(scores.values()))) if scores else []
    chosen = metric or state.report.primary_metric
    if metric is not None and metric not in metrics:
        msg = f"unknown metric {metric!r} (available: {', '.join(metrics)})"
        raise UnknownMetricError(msg)
    answerable = [q for q in state.question_set.questions if q.expected_passages]
    counted = [q for q in answerable if question_type in {None, q.type}]
    values = {
        config.id: _values(scores.get(config.id), chosen, [question.id for question in counted])
        for config in state.plan.configs
    }
    configs = {config.id: config for config in state.plan.configs}
    outputs = {output.config_id: output for output in state.worker_outputs}
    ranking = []
    for standing in rank_configs(values):
        config, output = configs[standing.config_id], outputs[standing.config_id]
        latencies = [item.latency_ms for item in output.retrievals]
        ranking.append(
            PipelineResult(
                pipeline=ResultPipeline(
                    id=config.id,
                    parser=config.parser,
                    chunker=config.chunker,
                    embedder=config.embedder,
                    retriever=config.retriever,
                    reranker=config.reranker,
                ),
                score=standing.score,
                values=values[config.id],
                tied_with_best=standing.tied_with_best,
                error=output.error,
                index_seconds=output.parse_seconds + output.index_seconds,
                query_ms=sum(latencies) / len(latencies) if latencies else 0,
            )
        )
    return RunResults(
        document_id=state.document_id,
        question_source=state.question_set.source,
        summary=state.report.summary,
        metric=chosen,
        metrics=metrics,
        question_types=list(dict.fromkeys(question.type for question in answerable)),
        questions=[ResultQuestion(id=q.id, text=q.question, type=q.type) for q in counted],
        ranking=ranking,
    )


def _values(scores: RetrievalScores | None, metric: str, question_ids: list[str]) -> list[float]:
    """Return the metric for each question asked for, or nothing for a config without scores."""
    if scores is None:
        return []
    every = zip(scores.questions, question_values(scores, metric), strict=True)
    by_id = {question.question_id: value for question, value in every}
    return [by_id[question_id] for question_id in question_ids]
