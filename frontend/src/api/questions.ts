/**
 * One question of a finished run, from `GET /api/runs/{runId}/questions/{questionId}`.
 *
 * Mirrors `backend/src/rag_hive/runs/questions.py`. `schema.test.ts` checks these against the
 * exported `schema.json`; change both sides in the same commit.
 */
import { config } from "../config";
import { API_PREFIX, ApiError, getJson } from "./client";

/** Pixels per PDF point in a page image (`PAGE_IMAGE_SCALE` in the backend). */
export const PAGE_IMAGE_SCALE = 2;

/** Rectangle on a page, in PDF points from the top-left corner. */
export interface BoundingBox {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
}

/** A passage the pipelines had to find. */
export interface QuestionPassage {
  page: number;
  text: string;
  /** Its lines on the page, empty when the text layer doesn't hold it. */
  boxes: BoundingBox[];
}

/** A chunk one pipeline retrieved. */
export interface QuestionHit {
  text: string;
  page: number;
  pageEnd: number;
  elementType: string;
  /** Where it is on `page`, `null` when the parser gives no position. */
  bbox: BoundingBox | null;
  /** Positions in `QuestionDetail.passages` found with this chunk. */
  passages: number[];
}

/** What one pipeline retrieved for the question. */
export interface PipelineHits {
  pipelineId: string;
  error: string | null;
  /** Best first. */
  hits: QuestionHit[];
}

/** Body of `GET /api/runs/{runId}/questions/{questionId}`. */
export interface QuestionDetail {
  id: string;
  documentId: string;
  text: string;
  answer: string;
  type: string;
  passages: QuestionPassage[];
  pipelines: PipelineHits[];
}

/** Narrow an unknown JSON body to a `QuestionDetail`. Checks the envelope, not every hit. */
export function isQuestionDetail(value: unknown): value is QuestionDetail {
  if (typeof value !== "object" || value === null) return false;
  const body = value as Record<string, unknown>;
  return (
    typeof body.text === "string" &&
    typeof body.documentId === "string" &&
    Array.isArray(body.passages) &&
    Array.isArray(body.pipelines)
  );
}

/** Fetch one question of a run. Rejects with `ApiError`, whose message can be shown. */
export async function getQuestion(
  runId: string,
  questionId: string,
  signal?: AbortSignal,
): Promise<QuestionDetail> {
  const path = `/runs/${encodeURIComponent(runId)}/questions/${encodeURIComponent(questionId)}`;
  const body = await getJson(path, signal);
  if (!isQuestionDetail(body))
    throw new ApiError(`GET ${API_PREFIX}${path} returned an unexpected body`);
  return body;
}

/** Address of a page's image. */
export function pageImageUrl(documentId: string, page: number): string {
  return `${config.apiBaseUrl}${API_PREFIX}/documents/${encodeURIComponent(documentId)}/pages/${String(page)}`;
}
