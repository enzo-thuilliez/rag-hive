"""Judge: scores every worker's retrievals against the question set with evaluation code."""

import asyncio
from typing import TypedDict

from langgraph.runtime import get_runtime
from pydantic import Field, PositiveInt

from rag_hive.agents.context import AgentContext, AgentEmitter
from rag_hive.agents.qa_generator import QuestionSet
from rag_hive.agents.worker import WorkerOutput
from rag_hive.core.data import DataModel
from rag_hive.evaluation.metrics.retrieval import RetrievalScores
from rag_hive.evaluation.scoring import score_questions
from rag_hive.events.schema import AgentName


class JudgeInput(DataModel):
    """What the Judge reads from the workflow state."""

    run_id: str
    question_set: QuestionSet
    worker_outputs: list[WorkerOutput]
    ks: list[PositiveInt] = Field(min_length=1)
    token_budgets: list[PositiveInt] = Field(min_length=1)


class ConfigScores(DataModel):
    """Scores of one config."""

    config_id: str
    retrieval: RetrievalScores | None = Field(
        default=None, description="None when the worker failed or no question is answerable."
    )
    error: str | None = Field(default=None, description="The worker's error, passed through.")


class Scores(DataModel):
    """Scores of every config of the run."""

    configs: list[ConfigScores]


class JudgeUpdate(TypedDict):
    """State keys the Judge node writes."""

    scores: Scores


async def run_judge(inp: JudgeInput, context: AgentContext) -> Scores:
    """Score each worker output.

    Returns the scores in the order of the outputs. Matches each question's hits to its expected
    passages (`rag_hive.evaluation.span_matching.match_spans`), then averages the retrieval
    metrics (`rag_hive.evaluation.metrics.retrieval.score_retrieval`). Every number comes from
    those functions, never from LLM text (AGENTS.md principle 2).
    """
    emitter = AgentEmitter(context.events, inp.run_id, AgentName.JUDGE)
    with emitter.working(f"Score {len(inp.worker_outputs)} pipelines") as emit:
        configs = []
        for position, output in enumerate(inp.worker_outputs, start=1):
            retrieval = None
            if output.error is None:
                retrieval = await asyncio.to_thread(
                    score_questions,
                    inp.question_set.questions,
                    {
                        item.question_id: [hit.chunk for hit in item.hits]
                        for item in output.retrievals
                    },
                    inp.ks,
                    inp.token_budgets,
                )
            configs.append(
                ConfigScores(config_id=output.config_id, retrieval=retrieval, error=output.error)
            )
            emit.progress(f"Scored {output.config_id}", position / len(inp.worker_outputs))
        scored = sum(config.retrieval is not None for config in configs)
        emit.handoff(AgentName.REPORTER, "The scores are ready")
        emit.result(
            f"{scored} of {len(configs)} pipelines scored",
            {"scored": scored, "failed": sum(config.error is not None for config in configs)},
        )
    return Scores(configs=configs)


async def judge_node(state: JudgeInput) -> JudgeUpdate:
    """LangGraph node: score all worker outputs and store `scores`."""
    context = get_runtime(AgentContext).context
    return {"scores": await run_judge(state, context)}
