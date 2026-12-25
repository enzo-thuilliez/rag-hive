"""One question of a finished run: its passages, and what each pipeline retrieved for it."""

from pathlib import Path

from pydantic import Field

from rag_hive.agents.state import WorkflowState
from rag_hive.core.models import BoundingBox, ElementType
from rag_hive.core.pages import UnknownPageError
from rag_hive.core.wire import WireModel
from rag_hive.evaluation.golden import GoldenQuestion, QuestionType
from rag_hive.evaluation.span_matching import match_spans
from rag_hive.runs.pages import locate_passage


class UnknownQuestionError(LookupError):
    """The run asked no such question."""


class QuestionPassage(WireModel):
    """A passage the pipelines had to find."""

    page: int
    text: str
    boxes: list[BoundingBox] = Field(
        description="Its lines on the page. Empty when the text layer doesn't hold it."
    )


class QuestionHit(WireModel):
    """A chunk one pipeline retrieved."""

    text: str
    page: int
    page_end: int
    element_type: ElementType
    bbox: BoundingBox | None = Field(
        description="Where it is on `page`. None when the parser gives no position."
    )
    passages: list[int] = Field(
        description="Positions in `QuestionDetail.passages` found with this chunk."
    )


class PipelineHits(WireModel):
    """What one pipeline retrieved for the question."""

    pipeline_id: str
    error: str | None = Field(description="Why the pipeline failed, None if it ran.")
    hits: list[QuestionHit] = Field(description="Best first.")


class QuestionDetail(WireModel):
    """Body of `GET /api/runs/{run_id}/questions/{question_id}`."""

    id: str
    document_id: str
    text: str
    answer: str
    type: QuestionType
    passages: list[QuestionPassage]
    pipelines: list[PipelineHits] = Field(description="In the order of the plan.")


def question_detail(state: WorkflowState, question_id: str) -> QuestionDetail:
    """Gather everything a finished run knows about one question. Blocking.

    Raises:
        UnknownQuestionError: If the run asked no such question.
    """
    questions = state.question_set.questions if state.question_set else []
    question = next((item for item in questions if item.id == question_id), None)
    if question is None:
        msg = f"the run has no question {question_id!r}"
        raise UnknownQuestionError(msg)
    outputs = {output.config_id: output for output in state.worker_outputs}
    pipelines = []
    for config in state.plan.configs if state.plan else []:
        output = outputs[config.id]
        chunks = [
            hit.chunk
            for item in output.retrievals
            if item.question_id == question_id
            for hit in item.hits
        ]
        covered = match_spans(chunks, question.expected_passages).covered
        pipelines.append(
            PipelineHits(
                pipeline_id=config.id,
                error=output.error,
                hits=[
                    QuestionHit(
                        text=chunk.text,
                        page=chunk.page,
                        page_end=chunk.last_page,
                        element_type=chunk.element_type,
                        bbox=chunk.bbox,
                        passages=sorted(found),
                    )
                    for chunk, found in zip(chunks, covered, strict=True)
                ],
            )
        )
    return QuestionDetail(
        id=question.id,
        document_id=state.document_id,
        text=question.question,
        answer=question.answer,
        type=question.type,
        passages=_passages(state.pdf_path, question),
        pipelines=pipelines,
    )


def _passages(pdf_path: Path, question: GoldenQuestion) -> list[QuestionPassage]:
    """Locate each expected passage on its page."""
    located = []
    for passage in question.expected_passages:
        try:
            boxes = locate_passage(pdf_path, passage.page, passage.text)
        except UnknownPageError:
            boxes = []
        located.append(QuestionPassage(page=passage.page, text=passage.text, boxes=boxes))
    return located
