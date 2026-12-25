"""Review endpoints: the draft questions of the corpus documents, and a person's decisions."""

import asyncio
from typing import Annotated

from fastapi import APIRouter, Depends, HTTPException, status
from pydantic import Field, ValidationError

from rag_hive.config import Settings, get_settings
from rag_hive.core.models import BoundingBox
from rag_hive.core.pages import UnknownPageError
from rag_hive.core.wire import WireModel
from rag_hive.corpus.manifest import load_manifest
from rag_hive.evaluation.decisions import Decision, UnknownDraftError, decide, load_decisions
from rag_hive.evaluation.golden import Difficulty, GoldenQuestion, QuestionType
from rag_hive.evaluation.review import page_texts, passage_problems
from rag_hive.runs.documents import (
    MissingFileError,
    UnknownDocumentError,
    find_document,
    list_documents,
)
from rag_hive.runs.pages import locate_passage

router = APIRouter(prefix="/reviews", tags=["reviews"])


class ReviewDocument(WireModel):
    """Where the review of one document stands."""

    id: str
    title: str
    ready: bool = Field(description="Whether the PDF is on the backend's machine.")
    undecided: int = Field(ge=0)
    accepted: int = Field(ge=0)
    rejected: int = Field(ge=0)


class ReviewsResponse(WireModel):
    """Body of `GET /api/reviews`."""

    documents: list[ReviewDocument] = Field(description="The documents that have questions.")


class ReviewPassage(WireModel):
    """A passage that answers a question."""

    page: int = Field(description="1-based page of the PDF file.")
    text: str


class ReviewDecision(WireModel):
    """Body of `PUT /api/reviews/{document_id}/questions/{question_id}`: the question as edited."""

    decision: Decision
    question: str
    answer: str
    type: QuestionType
    difficulty: Difficulty
    passages: list[ReviewPassage]


class ReviewQuestion(ReviewDecision):
    """A question and what was decided about it."""

    id: str


class ReviewQuestionsResponse(WireModel):
    """Body of `GET /api/reviews/{document_id}`."""

    document_id: str
    title: str
    questions: list[ReviewQuestion] = Field(description="Undecided ones first.")


class ReviewCheck(WireModel):
    """Body of `GET /api/reviews/{document_id}/questions/{question_id}/check`."""

    boxes: list[list[BoundingBox]] = Field(
        description="Lines of each passage on its page. Empty when the text layer doesn't hold it."
    )
    problems: list[str] = Field(description="What makes a passage hard to score.")


@router.get("")
async def get_reviews(settings: Annotated[Settings, Depends(get_settings)]) -> ReviewsResponse:
    """List the documents that have questions, with how many are decided."""
    return ReviewsResponse(documents=await asyncio.to_thread(_documents, settings))


@router.get("/{document_id}")
async def get_review_questions(
    document_id: str, settings: Annotated[Settings, Depends(get_settings)]
) -> ReviewQuestionsResponse:
    """Return every question of a document with its decision.

    Raises:
        HTTPException: 404 if the corpus has no such document.
    """
    title = await asyncio.to_thread(_title, document_id, settings)
    decisions = await asyncio.to_thread(load_decisions, settings.golden_dir, document_id)
    return ReviewQuestionsResponse(
        document_id=document_id,
        title=title,
        questions=[_to_wire(question, decision) for question, decision in decisions],
    )


@router.get("/{document_id}/questions/{question_id}/check")
async def check_review_question(
    document_id: str, question_id: str, settings: Annotated[Settings, Depends(get_settings)]
) -> ReviewCheck:
    """Locate the passages of a saved question in the PDF, and check that they can be scored.

    Raises:
        HTTPException: 404 if there is no such document or question, or its PDF is not here.
    """
    await asyncio.to_thread(_title, document_id, settings)
    question = await asyncio.to_thread(_find, document_id, question_id, settings)
    try:
        document = await asyncio.to_thread(find_document, document_id, settings)
        boxes = [
            await asyncio.to_thread(locate_passage, document.path, passage.page, passage.text)
            for passage in question.expected_passages
        ]
    except (UnknownDocumentError, MissingFileError, UnknownPageError) as error:
        raise HTTPException(status.HTTP_404_NOT_FOUND, str(error)) from error
    pages = sorted({passage.page for passage in question.expected_passages})
    texts = await page_texts(document.path, pages) if pages else {}
    return ReviewCheck(boxes=boxes, problems=passage_problems(question, texts))


@router.put("/{document_id}/questions/{question_id}")
async def decide_review_question(
    document_id: str,
    question_id: str,
    body: ReviewDecision,
    settings: Annotated[Settings, Depends(get_settings)],
) -> ReviewQuestion:
    """Save a question as edited, with what the person decided.

    Raises:
        HTTPException: 404 if there is no such document or question, 422 if the edit does not
            make a valid question.
    """
    await asyncio.to_thread(_title, document_id, settings)
    try:
        question = GoldenQuestion.model_validate(
            {
                "id": question_id,
                "document_id": document_id,
                "question": body.question.strip(),
                "answer": body.answer.strip(),
                "type": body.type,
                "difficulty": body.difficulty,
                "expected_passages": [
                    {"page": passage.page, "text": passage.text.strip()}
                    for passage in body.passages
                ],
            }
        )
    except ValidationError as error:
        reason = _reason(error)
        raise HTTPException(status.HTTP_422_UNPROCESSABLE_CONTENT, reason) from error
    if not question.answer:
        raise HTTPException(status.HTTP_422_UNPROCESSABLE_CONTENT, "the answer is empty")
    try:
        await asyncio.to_thread(decide, settings.golden_dir, question, body.decision)
    except UnknownDraftError as error:
        raise HTTPException(status.HTTP_404_NOT_FOUND, str(error)) from error
    return _to_wire(question, body.decision)


def _documents(settings: Settings) -> list[ReviewDocument]:
    """Count the decisions of each document of the corpus."""
    known = {entry.id for entry in load_manifest(settings.corpus_manifest_path)}
    documents = []
    for document in list_documents(settings):
        if document.id not in known:
            continue
        found = [decision for _, decision in load_decisions(settings.golden_dir, document.id)]
        if found:
            documents.append(
                ReviewDocument(
                    id=document.id,
                    title=document.title,
                    ready=document.ready,
                    undecided=found.count("undecided"),
                    accepted=found.count("accepted"),
                    rejected=found.count("rejected"),
                )
            )
    return documents


def _title(document_id: str, settings: Settings) -> str:
    """Return a corpus document's title. Its id becomes a file name, so it is checked first.

    Raises:
        HTTPException: 404 if the corpus has no such document.
    """
    for entry in load_manifest(settings.corpus_manifest_path):
        if entry.id == document_id:
            return entry.title
    raise HTTPException(status.HTTP_404_NOT_FOUND, f"unknown document {document_id!r}")


def _find(document_id: str, question_id: str, settings: Settings) -> GoldenQuestion:
    """Return one question of a document.

    Raises:
        HTTPException: 404 if the document has no such question.
    """
    for question, _ in load_decisions(settings.golden_dir, document_id):
        if question.id == question_id:
            return question
    detail = f"{document_id!r} has no question {question_id!r}"
    raise HTTPException(status.HTTP_404_NOT_FOUND, detail)


def _to_wire(question: GoldenQuestion, decision: Decision) -> ReviewQuestion:
    """Return a question as sent to the dashboard."""
    return ReviewQuestion(
        id=question.id,
        decision=decision,
        question=question.question,
        answer=question.answer,
        type=question.type,
        difficulty=question.difficulty,
        passages=[
            ReviewPassage(page=passage.page, text=passage.text)
            for passage in question.expected_passages
        ],
    )


def _reason(error: ValidationError) -> str:
    """Say in one line what is wrong with an edited question."""
    first = error.errors()[0]
    where = " ".join(
        str(part + 1) if isinstance(part, int) else part.replace("_", " ") for part in first["loc"]
    )
    reason = first["msg"].removeprefix("Value error, ")
    return f"{where}: {reason}" if where else reason
