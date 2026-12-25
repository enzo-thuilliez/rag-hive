from pathlib import Path

import pytest
from pydantic import ValidationError

from rag_hive.agents.profiler import DocumentProfile
from rag_hive.agents.qa_generator import (
    NoQuestionError,
    QAGeneratorInput,
    _Draft,
    run_qa_generator,
)
from rag_hive.corpus.models import DocumentProperties
from rag_hive.evaluation.golden import ExpectedPassage, GoldenQuestion
from rag_hive.events.schema import ErrorEvent, ProgressEvent
from tests.documents import text_at, write_pdf
from tests.fakes import RUN_ID, FakeLLM, fake_context, published, types

pytestmark = pytest.mark.anyio

FLAGS = dict.fromkeys(DocumentProperties.model_fields, False)
PROFILE = DocumentProfile(
    pages=3, language="en", chars_per_page=900, properties=DocumentProperties.model_validate(FLAGS)
)


def page(name: str) -> list[str]:
    """12 lines of 8 words, all different from one page and line to the next."""
    return [
        text_at(10, 20 * n, " ".join(f"{name}{n}{letter}" for letter in "abcdefgh"), size=9)
        for n in range(1, 13)
    ]


def passage(name: str, lines: int = 2) -> str:
    return "\n".join(
        " ".join(f"{name}{n}{letter}" for letter in "abcdefgh") for n in range(3, 3 + lines)
    )


def draft(text: str) -> _Draft:
    return _Draft(question="What is it?", answer="That.", passage=text)


@pytest.fixture
def pdf(tmp_path: Path) -> Path:
    return write_pdf(tmp_path / "doc.pdf", [page("x"), [text_at(10, 20, "Cover")], page("z")])


def task(pdf: Path, golden: list[GoldenQuestion] | None = None) -> QAGeneratorInput:
    return QAGeneratorInput(
        run_id=RUN_ID, document_id="doc", pdf_path=pdf, profile=PROFILE, golden_set=golden or []
    )


async def test_the_golden_set_is_used_as_is(pdf: Path) -> None:
    golden = GoldenQuestion(
        id="q",
        document_id="doc",
        question="?",
        answer="!",
        type="factual",
        difficulty="easy",
        expected_passages=[ExpectedPassage(page=1, text="x")],
    )
    context, bus = fake_context()

    result = await run_qa_generator(task(pdf, [golden]), context)

    assert (result.questions, result.source) == ([golden], "golden")
    assert types(await published(bus)) == ["agent_started", "handoff", "result"]


async def test_generates_one_question_per_page_with_text(pdf: Path) -> None:
    context, bus = fake_context(draft(passage("x")), draft(passage("z")))

    result = await run_qa_generator(task(pdf), context)

    assert result.source == "generated"
    assert [q.expected_passages[0].page for q in result.questions] == [1, 3]
    assert isinstance(context.llm, FakeLLM)
    assert "x1a" in context.llm.prompts[0]
    events = await published(bus)
    assert types(events) == ["agent_started", "progress", "progress", "handoff", "result"]
    assert [e.fraction for e in events if isinstance(e, ProgressEvent)] == [0.5, 1]


async def test_unverifiable_questions_are_dropped(pdf: Path) -> None:
    context, bus = fake_context(draft(passage("z")), draft(passage("z")))

    result = await run_qa_generator(task(pdf), context)

    assert [q.id for q in result.questions] == ["generated-2"]
    notes = [e.message for e in await published(bus) if isinstance(e, ProgressEvent)]
    assert notes[0] == "Page 1: passage not in the page, question dropped"


async def test_without_any_usable_question_the_agent_fails(pdf: Path) -> None:
    with pytest.raises(ValidationError) as invalid:
        _Draft.model_validate({})
    context, bus = fake_context(invalid.value, draft(passage("z", lines=1)))

    with pytest.raises(NoQuestionError, match="2 pages"):
        await run_qa_generator(task(pdf), context)

    events = await published(bus)
    notes = [e.message for e in events if isinstance(e, ProgressEvent)]
    assert notes == [
        "Page 1: the reply was not a question",
        "Page 3: passage too short to be matched, question dropped",
    ]
    assert isinstance(events[-1], ErrorEvent)
