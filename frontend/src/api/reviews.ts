/**
 * Review of the draft questions, from `/api/reviews`.
 *
 * Mirrors `backend/src/rag_hive/api/reviews.py`. `schema.test.ts` checks these against the
 * exported `schema.json`; change both sides in the same commit.
 */
import { API_PREFIX, ApiError, getJson, requestJson } from "./client";
import type { BoundingBox } from "./questions";

/** What a person can decide about a question. */
export const DECISIONS = ["undecided", "accepted", "rejected"] as const;
/** One of `DECISIONS`. */
export type Decision = (typeof DECISIONS)[number];

/** What kind of reasoning a question needs. */
export const QUESTION_TYPES = [
  "factual",
  "table",
  "definition",
  "multi_hop",
  "procedural",
  "unanswerable",
] as const;
/** One of `QUESTION_TYPES`. */
export type QuestionType = (typeof QUESTION_TYPES)[number];

/** How hard a question is to answer. */
export const DIFFICULTIES = ["easy", "medium", "hard"] as const;
/** One of `DIFFICULTIES`. */
export type Difficulty = (typeof DIFFICULTIES)[number];

/** Where the review of one document stands. */
export interface ReviewDocument {
  id: string;
  title: string;
  /** Whether the PDF is on the backend's machine. */
  ready: boolean;
  undecided: number;
  accepted: number;
  rejected: number;
}

/** A passage that answers a question. */
export interface ReviewPassage {
  page: number;
  text: string;
}

/** Body of `PUT /api/reviews/{documentId}/questions/{questionId}`: the question as edited. */
export interface ReviewDecision {
  decision: Decision;
  question: string;
  answer: string;
  type: QuestionType;
  difficulty: Difficulty;
  passages: ReviewPassage[];
}

/** A question and what was decided about it. */
export interface ReviewQuestion extends ReviewDecision {
  id: string;
}

/** Body of `GET /api/reviews/{documentId}`. */
export interface ReviewQuestions {
  documentId: string;
  title: string;
  /** Undecided ones first. */
  questions: ReviewQuestion[];
}

/** Body of `GET /api/reviews/{documentId}/questions/{questionId}/check`. */
export interface ReviewCheck {
  /** Lines of each passage on its page, empty when the text layer doesn't hold it. */
  boxes: BoundingBox[][];
  /** What makes a passage hard to score. */
  problems: string[];
}

/** Check that a body has lists under these names, and return it. */
function withLists(body: unknown, path: string, ...names: string[]): unknown {
  const fields = body as Record<string, unknown> | null;
  if (!names.every((name) => Array.isArray(fields?.[name])))
    throw new ApiError(`${API_PREFIX}${path} returned an unexpected body`);
  return body;
}

/** List the documents that have questions. Rejects with `ApiError`, whose message can be shown. */
export async function getReviews(signal?: AbortSignal): Promise<ReviewDocument[]> {
  const body = withLists(await getJson("/reviews", signal), "/reviews", "documents");
  return (body as { documents: ReviewDocument[] }).documents;
}

/** Fetch every question of a document. Rejects with `ApiError`, whose message can be shown. */
export async function getReviewQuestions(
  documentId: string,
  signal?: AbortSignal,
): Promise<ReviewQuestions> {
  const path = `/reviews/${encodeURIComponent(documentId)}`;
  return withLists(await getJson(path, signal), path, "questions") as ReviewQuestions;
}

function questionPath(documentId: string, questionId: string): string {
  return `/reviews/${encodeURIComponent(documentId)}/questions/${encodeURIComponent(questionId)}`;
}

/** Locate the passages of a saved question. Rejects with `ApiError`, whose message can be shown. */
export async function checkQuestion(
  documentId: string,
  questionId: string,
  signal?: AbortSignal,
): Promise<ReviewCheck> {
  const path = `${questionPath(documentId, questionId)}/check`;
  return withLists(await getJson(path, signal), path, "boxes", "problems") as ReviewCheck;
}

/** Save a question with a decision. Rejects with `ApiError`, whose message can be shown. */
export async function decideQuestion(
  documentId: string,
  { id, ...question }: ReviewQuestion,
): Promise<ReviewQuestion> {
  const path = questionPath(documentId, id);
  const body = await requestJson(path, {
    method: "PUT",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(question satisfies ReviewDecision),
  });
  return withLists(body, path, "passages") as ReviewQuestion;
}
