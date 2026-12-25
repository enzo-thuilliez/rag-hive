/** The components a run can compare. Mirrors `backend/src/rag_hive/api/components.py`. */
import { API_PREFIX, ApiError, getJson } from "./client";

/** One component registered in the backend. */
export interface ComponentItem {
  name: string;
  summary: string;
  /** Why it can't run on the backend's machine, `null` if it can. */
  missing: string | null;
}

/** One retriever, and what it combines with. */
export interface RetrieverItem extends ComponentItem {
  usesEmbeddings: boolean;
  /** The one chunker it runs with, `null` for any. */
  onlyWith: string | null;
}

/** Body of `GET /api/components`. */
export interface ComponentsResponse {
  parsers: ComponentItem[];
  chunkers: ComponentItem[];
  embedders: ComponentItem[];
  retrievers: RetrieverItem[];
  /** Off unless a run asks for them. */
  rerankers: ComponentItem[];
}

function isItem(value: unknown): value is ComponentItem {
  if (typeof value !== "object" || value === null) return false;
  const item = value as Record<string, unknown>;
  return typeof item.name === "string" && ["string", "object"].includes(typeof item.missing);
}

function isComponentsResponse(value: unknown): value is ComponentsResponse {
  if (typeof value !== "object" || value === null) return false;
  const body = value as Record<string, unknown>;
  return [body.parsers, body.chunkers, body.embedders, body.retrievers, body.rerankers].every(
    (items) => Array.isArray(items) && items.every(isItem),
  );
}

/** Fetch the registered components. Rejects with `ApiError` when it can't. */
export async function getComponents(signal?: AbortSignal): Promise<ComponentsResponse> {
  const body = await getJson("/components", signal);
  if (!isComponentsResponse(body))
    throw new ApiError(`GET ${API_PREFIX}/components returned an unexpected body`);
  return body;
}
