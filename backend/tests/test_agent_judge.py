import pytest

from rag_hive.agents.judge import JudgeInput, run_judge
from rag_hive.agents.qa_generator import QuestionSet
from rag_hive.agents.worker import WorkerOutput
from rag_hive.benchmark.models import QuestionRetrieval
from rag_hive.core.models import Chunk, ScoredChunk
from rag_hive.evaluation.golden import ExpectedPassage, GoldenQuestion
from tests.fakes import RUN_ID, FakeLLM, fake_context, published, types

pytestmark = pytest.mark.anyio

FEE = "The annual fee is 0.35 percent"


def question(slug: str, *passages: str) -> GoldenQuestion:
    return GoldenQuestion(
        id=slug,
        document_id="doc",
        question="?",
        answer="!",
        type="factual" if passages else "unanswerable",
        difficulty="easy",
        expected_passages=[ExpectedPassage(page=1, text=text) for text in passages],
    )


def output(number: int, *texts: str, error: str | None = None) -> WorkerOutput:
    hits = [
        ScoredChunk(
            chunk=Chunk(id=f"c{n}", text=text, page=1, element_type="text", parser="fake"),
            score=1 / n,
        )
        for n, text in enumerate(texts, start=1)
    ]
    retrievals = [QuestionRetrieval(question_id="fee", hits=hits, latency_ms=1)]
    return WorkerOutput(
        config_id=f"cfg-{number}",
        worker_id=f"worker-{number}",
        retrievals=[] if error else retrievals,
        error=error,
    )


def task(questions: list[GoldenQuestion], *outputs: WorkerOutput) -> JudgeInput:
    return JudgeInput(
        run_id=RUN_ID,
        question_set=QuestionSet(questions=questions, source="golden"),
        worker_outputs=list(outputs),
        ks=[1, 2],
        token_budgets=[100],
    )


async def test_scores_come_from_the_metrics_not_the_llm() -> None:
    context, bus = fake_context()
    outputs = [output(1, "Contact us", FEE), output(2, error="no model"), output(3, "Contact us")]

    scores = await run_judge(task([question("fee", FEE), question("ceo")], *outputs), context)

    first, failed, missed = scores.configs
    assert first.retrieval is not None
    assert first.retrieval.question_count == 1
    assert first.retrieval.recall_at_k == {1: 0, 2: 1}
    assert first.retrieval.mrr == 0.5
    assert (failed.retrieval, failed.error) == (None, "no model")
    assert missed.retrieval is not None
    assert missed.retrieval.mrr == 0
    assert isinstance(context.llm, FakeLLM)
    assert context.llm.prompts == []
    events = await published(bus)
    assert types(events) == ["agent_started", *["progress"] * 3, "handoff", "result"]


async def test_no_answerable_question_gives_no_score() -> None:
    context, _ = fake_context()

    scores = await run_judge(task([question("ceo")], output(1, FEE)), context)

    assert (scores.configs[0].retrieval, scores.configs[0].error) == (None, None)
