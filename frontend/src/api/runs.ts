/** The list of runs. Mirrors `RunsResponse` in `backend/src/rag_hive/api/runs.py`. */
import { API_PREFIX, ApiError, getJson, requestJson } from "./client";

/** Every state a run can be in (`RunStatus` in `backend/src/rag_hive/runs/manager.py`). */
export const RUN_STATUSES = ["running", "finished", "failed", "cancelled"] as const;

/** Where a run stands. */
export type RunStatus = (typeof RUN_STATUSES)[number];

/** One run, saved or going on. */
export interface RunItem {
  runId: string;
  documentId: string;
  /** ISO 8601. */
  startedAt: string;
  status: RunStatus;
}

function isRunItem(value: unknown): value is RunItem {
  if (typeof value !== "object" || value === null) return false;
  const item = value as Record<string, unknown>;
  return (
    typeof item.runId === "string" &&
    typeof item.documentId === "string" &&
    typeof item.startedAt === "string" &&
    RUN_STATUSES.some((status) => status === item.status)
  );
}

/** List every run, latest first. Rejects with `ApiError` when it can't. */
export async function getRuns(signal?: AbortSignal): Promise<RunItem[]> {
  const body = (await getJson("/runs", signal)) as { runs?: unknown } | null;
  const runs = body?.runs;
  if (!Array.isArray(runs) || !runs.every(isRunItem))
    throw new ApiError(`GET ${API_PREFIX}/runs returned an unexpected body`);
  return runs;
}

/** Stop a run. Its event stream then ends. Rejects with `ApiError`, whose message can be shown. */
export async function cancelRun(runId: string): Promise<void> {
  await requestJson(`/runs/${encodeURIComponent(runId)}/cancel`, { method: "POST" });
}
