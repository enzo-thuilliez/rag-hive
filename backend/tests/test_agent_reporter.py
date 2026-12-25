import pytest

from rag_hive.agents.judge import ConfigScores, Scores
from rag_hive.agents.planner import Plan
from rag_hive.agents.profiler import DocumentProfile
from rag_hive.agents.reporter import ReporterInput, run_reporter
from rag_hive.benchmark.models import PipelineConfig
from rag_hive.corpus.models import DocumentProperties
from rag_hive.evaluation.metrics.retrieval import score_retrieval
from rag_hive.evaluation.span_matching import SpanMatch
from rag_hive.events.schema import ProgressEvent, ResultEvent
from tests.fakes import RUN_ID, FakeLLM, fake_context, published, types

pytestmark = pytest.mark.anyio

FLAGS = dict.fromkeys(DocumentProperties.model_fields, False)
PROFILE = DocumentProfile(
    pages=3, language="en", chars_per_page=900, properties=DocumentProperties.model_validate(FLAGS)
)


def scores(number: int, found: int | None) -> ConfigScores:
    """Scores of a config that finds the first `found` of 20 passages, or failed if None."""
    if found is None:
        return ConfigScores(config_id=f"cfg-{number}", error="no model")
    matches = {
        f"q{n}": SpanMatch(1, (frozenset({0} if n < found else set()),), (100,)) for n in range(20)
    }
    retrieval = score_retrieval(matches, [1], [2000, 500])
    return ConfigScores(config_id=f"cfg-{number}", retrieval=retrieval)


def task(*found: int | None) -> ReporterInput:
    configs = [
        PipelineConfig(id=f"cfg-{n}", parser="pypdf", chunker=f"chunker{n}", retriever="bm25")
        for n in range(1, len(found) + 1)
    ]
    return ReporterInput(
        run_id=RUN_ID,
        profile=PROFILE,
        plan=Plan(configs=configs, rationale="All."),
        scores=Scores(configs=[scores(n, value) for n, value in enumerate(found, start=1)]),
    )


async def test_ranks_by_score_with_ties_and_failures() -> None:
    context, bus = fake_context("Use chunker3.")

    report = await run_reporter(task(5, None, 18, 17), context)

    assert report.primary_metric == "recall@2000 tokens"
    assert [(e.rank, e.config.id, e.tied_with_best) for e in report.ranking] == [
        (1, "cfg-3", False),
        (2, "cfg-4", True),
        (3, "cfg-1", False),
        (4, "cfg-2", False),
    ]
    assert report.summary == "Use chunker3."
    assert isinstance(context.llm, FakeLLM)
    assert "recall@2000 tokens at 0.90 over 20 questions" in context.llm.prompts[0]
    assert "cannot separate it from: pypdf / chunker4 / bm25" in context.llm.prompts[0]
    events = await published(bus)
    assert types(events) == ["agent_started", "progress", "result"]
    assert isinstance(events[-1], ResultEvent)
    assert events[-1].data["bestConfigId"] == "cfg-3"


async def test_the_report_survives_a_failing_llm() -> None:
    context, bus = fake_context(RuntimeError("Ollama is not running"))

    report = await run_reporter(task(18), context)

    assert report.summary.startswith("Best: pypdf / chunker1 / bm25")
    notes = [e.message for e in await published(bus) if isinstance(e, ProgressEvent)]
    assert "Ollama is not running" in notes[-1]


async def test_when_everything_failed_the_reason_is_the_summary() -> None:
    context, _ = fake_context()

    report = await run_reporter(task(None, None), context)

    assert report.primary_metric == "none"
    assert report.summary == "No pipeline could be scored: no model."
    assert [entry.rank for entry in report.ranking] == [1, 2]
