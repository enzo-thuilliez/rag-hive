from collections.abc import Iterator
from pathlib import Path

import pytest
import yaml
from pydantic import BaseModel, ValidationError

from rag_hive.config import get_settings
from rag_hive.evaluation import review
from rag_hive.evaluation.golden import ExpectedPassage, GoldenQuestion
from rag_hive.evaluation.review import Opinion, Verdict, main, render_review, review_questions
from rag_hive.llm import OllamaUnavailableError
from tests.documents import text_at, write_pdf
from tests.fakes import FakeLLM

pytestmark = pytest.mark.anyio

DOCUMENT = "ecb-economic-bulletin-2026-06"
FEE = "The annual fee is 0.35 percent of the assets, taken every month from the value of the fund"
PAGES = {1: f"Fees\n{FEE}.", 2: "Risks. Investors may lose all of their capital.", 3: "Contacts."}


def question(question_id: str, *passages: tuple[int, str]) -> GoldenQuestion:
    return GoldenQuestion(
        id=question_id,
        document_id=DOCUMENT,
        question="What is the annual fee?" if passages else "Who runs risks for investors?",
        answer="0.35%",
        type="factual" if passages else "unanswerable",
        difficulty="easy",
        expected_passages=[ExpectedPassage(page=page, text=text) for page, text in passages],
    )


def opinion(verdict: Verdict, reason: str = "It says so.") -> Opinion:
    return Opinion(verdict=verdict, reason=reason)


def invalid_reply() -> ValidationError:
    class Reply(BaseModel):
        verdict: int

    with pytest.raises(ValidationError) as caught:
        Reply.model_validate({})
    return caught.value


async def test_the_llm_reads_the_question_and_its_pages() -> None:
    llm = FakeLLM(opinion("supported"))

    (result,) = await review_questions([question("fee", (1, FEE))], PAGES, llm)

    assert not result.needs_a_person
    assert "Reference answer: 0.35%" in llm.prompts[0]
    assert "Page 1:\nFees" in llm.prompts[0]
    assert "Page 2:" not in llm.prompts[0]


async def test_an_unanswerable_question_is_checked_against_the_closest_pages() -> None:
    llm = FakeLLM(opinion("unsupported"))
    pages = PAGES | dict.fromkeys(range(4, 9), "Nothing here.")

    (result,) = await review_questions([question("who")], pages, llm)

    assert result.needs_a_person
    assert "Passages:\n(none)" in llm.prompts[0]
    assert "Page 2:\nRisks" in llm.prompts[0]


@pytest.mark.parametrize(
    ("passage", "problem"),
    [
        ((2, FEE), "not in the text of page 2"),
        ((2, FEE), "also on page 1"),
        ((1, "The annual fee is 0.35 percent"), "has 6 words"),
    ],
)
async def test_passages_are_checked_without_the_llm(passage: tuple[int, str], problem: str) -> None:
    (result,) = await review_questions(
        [question("fee", passage)], PAGES, FakeLLM(opinion("supported"))
    )

    assert result.needs_a_person
    assert any(problem in found for found in result.problems)


async def test_the_report_puts_decisions_first_and_goes_on_after_a_bad_reply() -> None:
    questions = [question(name, (1, FEE)) for name in ("good", "wrong", "lost")]
    llm = FakeLLM(
        opinion("supported"), opinion("answer_mismatch", "It is\n0.40%."), invalid_reply()
    )

    text = render_review(DOCUMENT, "fake", await review_questions(questions, PAGES, llm))

    assert "2 of 3 questions need a decision" in text
    assert "- **answer_mismatch**: It is 0.40%." in text
    assert "**No opinion**" in text
    assert text.index("## wrong") < text.index("## lost") < text.index("- good")


@pytest.fixture
def folder(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> Iterator[Path]:
    for name in ("CORPUS_RAW_DIR", "GOLDEN_DIR"):
        monkeypatch.setenv(name, str(tmp_path))
    monkeypatch.setenv("REVIEW_DIR", str(tmp_path / "reviews"))
    get_settings.cache_clear()
    golden = [question("fee", (1, FEE)).model_dump(mode="json")]
    (tmp_path / f"{DOCUMENT}.yaml").write_text(yaml.safe_dump(golden), encoding="utf-8")
    write_pdf(tmp_path / f"{DOCUMENT}.pdf", [[text_at(10, 50, FEE, size=6)]])
    yield tmp_path
    get_settings.cache_clear()


def test_command_writes_a_report_and_leaves_the_golden_set(
    folder: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.setattr(review, "create_llm", lambda _: FakeLLM(opinion("ambiguous")))
    before = (folder / f"{DOCUMENT}.yaml").read_bytes()

    assert main([DOCUMENT]) == 0

    (report,) = (folder / "reviews").iterdir()
    assert "**ambiguous**" in report.read_text(encoding="utf-8")
    assert (folder / f"{DOCUMENT}.yaml").read_bytes() == before


def test_command_explains_what_is_missing(
    folder: Path, monkeypatch: pytest.MonkeyPatch, caplog: pytest.LogCaptureFixture
) -> None:
    unavailable = OllamaUnavailableError("Ollama is not running")
    monkeypatch.setattr(review, "create_llm", lambda _: FakeLLM(unavailable))

    assert main(["nope"]) == 1
    assert main([DOCUMENT]) == 1
    (folder / f"{DOCUMENT}.pdf").unlink()
    assert main([DOCUMENT]) == 1

    assert "unknown document 'nope'" in caplog.text
    assert "Ollama is not running" in caplog.text
    assert "run `make corpus`" in caplog.text
    assert not (folder / "reviews").exists()
