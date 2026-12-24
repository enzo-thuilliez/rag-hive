/**
 * Results of a finished run, from `GET /api/runs/{runId}/results`.
 *
 * Mirrors `backend/src/rag_hive/runs/results.py`. `schema.test.ts` checks these against the
 * exported `schema.json`; change both sides in the same commit.
 */
import { API_PREFIX, ApiError, getJson } from "./client";

/** A question the pipelines were scored on. */
export interface ResultQuestion {
  id: string;
  text: string;
  type: string;
}

/** The components of a pipeline. */
export interface ResultPipeline {
  id: string;
  parser: string;
  chunker: string;
  /** `null` when the retriever uses no embeddings. */
  embedder: string | null;
  retriever: string;
  /** `null` when the results are kept as retrieved. */
  reranker: string | null;
}

/** One pipeline's place in the ranking. */
export interface PipelineResult {
  pipeline: ResultPipeline;
  /** Mean of `values`, `null` when it could not be scored. */
  score: number | null;
  /** The metric for each of `RunResults.questions`. */
  values: number[];
  tiedWithBest: boolean;
  error: string | null;
  indexSeconds: number;
  queryMs: number;
}

/** Body of `GET /api/runs/{runId}/results`. */
export interface RunResults {
  documentId: string;
  /** `golden`: reviewed by a person. `generated`: written by the LLM. `mixed`: some of each. */
  questionSource: "golden" | "generated" | "mixed";
  summary: string;
  /** What `ranking` sorts on, one of `metrics`. */
  metric: string;
  metrics: string[];
  questionTypes: string[];
  questions: ResultQuestion[];
  /** Best first; pipelines without a score last. */
  ranking: PipelineResult[];
}

/** Narrow an unknown JSON body to `RunResults`. Checks the envelope, not every row. */
export function isRunResults(value: unknown): value is RunResults {
  if (typeof value !== "object" || value === null) return false;
  const body = value as Record<string, unknown>;
  return (
    typeof body.metric === "string" &&
    typeof body.summary === "string" &&
    ["metrics", "questionTypes", "questions", "ranking"].every((key) => Array.isArray(body[key]))
  );
}

/** What to rank on. `null` keeps the run's own metric, or counts every question. */
export interface ResultsQuery {
  metric: string | null;
  questionType: string | null;
}

/** Fetch a run's ranking. Rejects with `ApiError`, whose message can be shown. */
export async function getRunResults(
  runId: string,
  { metric, questionType }: ResultsQuery,
  signal?: AbortSignal,
): Promise<RunResults> {
  const query = new URLSearchParams();
  if (metric !== null) query.set("metric", metric);
  if (questionType !== null) query.set("questionType", questionType);
  const path = `/runs/${encodeURIComponent(runId)}/results`;
  const body = await getJson(query.size > 0 ? `${path}?${query.toString()}` : path, signal);
  if (!isRunResults(body))
    throw new ApiError(`GET ${API_PREFIX}${path} returned an unexpected body`);
  return body;
}
