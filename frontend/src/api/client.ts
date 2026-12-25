/** Typed HTTP client for the RAG Hive backend. */
import { config } from "../config";
import type { RunGraph } from "./graph";

/** Prefix of every backend route (`API_PREFIX` in `backend/src/rag_hive/api/__init__.py`). */
export const API_PREFIX = "/api";

/** Body of `GET /api/health`. Mirrors `HealthResponse` in `backend/src/rag_hive/api/health.py`. */
export interface HealthResponse {
  status: "ok";
  version: string;
}

/** A request to the backend failed: network error, non-2xx status or unexpected body. */
export class ApiError extends Error {
  /** HTTP status, or `null` when no response was received. */
  readonly status: number | null;

  /** Create an error for a failed backend call. */
  constructor(message: string, status: number | null = null) {
    super(message);
    this.name = "ApiError";
    this.status = status;
  }
}

/** Narrow an unknown JSON body to a `HealthResponse`. */
export function isHealthResponse(value: unknown): value is HealthResponse {
  if (typeof value !== "object" || value === null) return false;
  const body = value as Record<string, unknown>;
  return body.status === "ok" && typeof body.version === "string";
}

/** The reason FastAPI gives in an error body, or `null` when there is none to show. */
async function errorDetail(response: Response): Promise<string | null> {
  try {
    const body = (await response.json()) as { detail?: unknown } | null;
    return typeof body?.detail === "string" ? body.detail : null;
  } catch {
    return null;
  }
}

/** Call `API_PREFIX + path` and return the parsed JSON body, or `null` when it has none. */
export async function requestJson(path: string, init: RequestInit = {}): Promise<unknown> {
  const url = `${config.apiBaseUrl}${API_PREFIX}${path}`;
  const call = `${init.method ?? "GET"} ${url}`;
  let response: Response;
  try {
    response = await fetch(url, init);
  } catch (error) {
    if (error instanceof DOMException && error.name === "AbortError") throw error;
    throw new ApiError(`${call} failed: ${String(error)}`);
  }
  if (!response.ok) {
    const detail = await errorDetail(response);
    throw new ApiError(detail ?? `${call} returned ${String(response.status)}`, response.status);
  }
  return response.status === 204 ? null : ((await response.json()) as unknown);
}

/** GET `API_PREFIX + path` and return the parsed JSON body. */
export function getJson(path: string, signal?: AbortSignal): Promise<unknown> {
  return requestJson(path, signal ? { signal } : {});
}

/** Fetch the backend health. Rejects with `ApiError` if it is unreachable or unhealthy. */
export async function getHealth(signal?: AbortSignal): Promise<HealthResponse> {
  const body = await getJson("/health", signal);
  if (!isHealthResponse(body))
    throw new ApiError(`GET ${API_PREFIX}/health returned an unexpected body`);
  return body;
}

/** Narrow an unknown JSON body to a `RunGraph`. Checks the envelope, not every node. */
export function isRunGraph(value: unknown): value is RunGraph {
  if (typeof value !== "object" || value === null) return false;
  const body = value as Record<string, unknown>;
  return typeof body.runId === "string" && Array.isArray(body.nodes) && Array.isArray(body.edges);
}

/** Fetch the workflow graph of a run. Rejects with `ApiError` when it can't. */
export async function getRunGraph(runId: string, signal?: AbortSignal): Promise<RunGraph> {
  const path = `/runs/${encodeURIComponent(runId)}/graph`;
  const body = await getJson(path, signal);
  if (!isRunGraph(body)) throw new ApiError(`GET ${API_PREFIX}${path} returned an unexpected body`);
  return body;
}

/** One document of `GET /api/documents`. Mirrors `DocumentItem` in `backend/src/rag_hive/api/documents.py`. */
export interface DocumentItem {
  id: string;
  title: string;
  /** Pages a run reads, `null` when not known yet. */
  pages: number | null;
  /** Whether the PDF is on the backend's machine. */
  ready: boolean;
  /** Reviewed questions; with none, the LLM writes them. */
  goldenQuestions: number;
}

function isDocumentItem(value: unknown): value is DocumentItem {
  if (typeof value !== "object" || value === null) return false;
  const item = value as Record<string, unknown>;
  return (
    typeof item.id === "string" &&
    typeof item.title === "string" &&
    typeof item.ready === "boolean" &&
    typeof item.goldenQuestions === "number"
  );
}

/** List what can be benchmarked. Rejects with `ApiError`, whose message can be shown. */
export async function getDocuments(signal?: AbortSignal): Promise<DocumentItem[]> {
  const body = (await getJson("/documents", signal)) as { documents?: unknown } | null;
  const documents = body?.documents;
  if (!Array.isArray(documents) || !documents.every(isDocumentItem))
    throw new ApiError(`GET ${API_PREFIX}/documents returned an unexpected body`);
  return documents;
}

/** The components switched on for a run. Mirrors `ChosenComponents`, in the same file as below. */
export interface ChosenComponents {
  parsers: string[];
  chunkers: string[];
  retrievers: string[];
  /** Each pipeline runs without, then with each of these. */
  rerankers: string[];
}

/** Body of `POST /api/runs`. Mirrors `StartRunRequest` in `backend/src/rag_hive/api/runs.py`. */
export interface StartRunRequest {
  documentId: string;
  /** What the Planner may choose from, `null` for everything that can run. */
  components: ChosenComponents | null;
}

/** Reply of `POST /api/runs`. Mirrors `StartRunResponse` in `backend/src/rag_hive/api/runs.py`. */
export interface StartRunResponse {
  runId: string;
}

/** Reply of `POST /api/documents`. Mirrors `UploadResponse` in `backend/src/rag_hive/api/documents.py`. */
export interface UploadResponse {
  documentId: string;
}

/** Read a string field of an unknown JSON body. */
function stringField(body: unknown, field: string, call: string): string {
  const value = (body as Record<string, unknown> | null)?.[field];
  if (typeof value !== "string") throw new ApiError(`${call} returned an unexpected body`);
  return value;
}

/** Start the workflow on a document. Rejects with `ApiError`, whose message can be shown. */
export async function startRun(
  documentId: string,
  components: ChosenComponents | null = null,
): Promise<StartRunResponse> {
  const request: StartRunRequest = { documentId, components };
  const body = await requestJson("/runs", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(request),
  });
  return { runId: stringField(body, "runId", `POST ${API_PREFIX}/runs`) };
}

/** Upload a PDF to benchmark. Rejects with `ApiError`, whose message can be shown. */
export async function uploadDocument(file: File): Promise<UploadResponse> {
  const body = await requestJson(`/documents?name=${encodeURIComponent(file.name)}`, {
    method: "POST",
    headers: { "Content-Type": "application/pdf" },
    body: file,
  });
  return { documentId: stringField(body, "documentId", `POST ${API_PREFIX}/documents`) };
}
