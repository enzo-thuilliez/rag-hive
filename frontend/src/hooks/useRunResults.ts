import { useCallback, useEffect, useState } from "react";
import { getRunResults, type ResultsQuery, type RunResults } from "../api/results";

/** Rankings already received. A finished run doesn't change, so going back shows them at once. */
const kept = new Map<string, RunResults>();

const nameOf = (runId: string, { metric, questionType }: ResultsQuery) =>
  JSON.stringify([runId, metric, questionType]);

/** A run's ranking, as far as it is known. */
export interface RunResultsState {
  /** The ranking asked for, or the previous one while the new one is on its way. */
  results: RunResults | null;
  /** Whatever was thrown by the last request, `null` when it worked. */
  error: unknown;
  /** Whether `results` still shows an earlier request. */
  pending: boolean;
  retry: () => void;
}

/** Load the ranking of a run, and keep showing the last one while another is loading. */
export function useRunResults(runId: string, query: ResultsQuery): RunResultsState {
  const { metric, questionType } = query;
  const wanted = nameOf(runId, query);
  const [reply, setReply] = useState<{
    request: string | null;
    results: RunResults | null;
    error: unknown;
  }>({ request: null, results: null, error: null });
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    const controller = new AbortController();
    const asked = { metric, questionType };
    const request = nameOf(runId, asked);
    getRunResults(runId, asked, controller.signal).then(
      (results) => {
        kept.set(request, results);
        setReply({ request, results, error: null });
      },
      (error: unknown) => {
        if (!controller.signal.aborted) setReply((before) => ({ ...before, request, error }));
      },
    );
    return () => {
      controller.abort();
    };
  }, [runId, metric, questionType, attempt]);

  const retry = useCallback(() => {
    setAttempt((count) => count + 1);
  }, []);

  if (reply.request === wanted)
    return { results: reply.results, error: reply.error, pending: false, retry };
  const known = kept.get(wanted);
  return { results: known ?? reply.results, error: null, pending: !known, retry };
}
