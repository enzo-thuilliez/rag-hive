/** Where a run stands, in one line, for the places that don't show its whole map. */
import { useEffect, useState } from "react";
import { AGENT_NAMES, type AgentEvent, type AgentName } from "../api/events";
import { followRun } from "../api/stream";
import { foldEvents } from "../lib/runState";

/** Shortest time between two looks at the events. */
const LOOK_MS = 300;

const DOING: Record<AgentName, string> = {
  profiler: "reading the PDF",
  planner: "choosing pipelines",
  qa_generator: "preparing questions",
  worker: "testing pipelines",
  judge: "scoring",
  reporter: "ranking",
};

/** How far a run is. */
export interface RunProgress {
  /** Steps finished, from 0 to `STEPS`. */
  done: number;
  /** What it does now, such as `3 of 12 pipelines tested`. */
  doing: string;
}

/** Steps of a run: one per agent role. */
export const STEPS = AGENT_NAMES.length;

/** Read the progress out of a run's events: counted, never estimated. */
export function progressOf(events: readonly AgentEvent[]): RunProgress {
  const { agents, workers } = foldEvents(events);
  const over = workers.filter(({ status }) => status === "done" || status === "failed").length;
  const isDone = (role: AgentName) =>
    role === "worker"
      ? workers.length > 0 && over === workers.length
      : agents.get(role)?.status === "done";
  const now = AGENT_NAMES.findIndex((role) => !isDone(role));
  const role = AGENT_NAMES[now];
  if (role === undefined) return { done: STEPS, doing: "done" };
  return {
    done: now,
    doing:
      role === "worker" && workers.length > 0
        ? `${String(over)} of ${String(workers.length)} pipelines tested`
        : DOING[role],
  };
}

/** `Step 4 of 6`, for a run that is going on. */
export function stepText({ done }: RunProgress): string {
  return `Step ${String(Math.min(done + 1, STEPS))} of ${String(STEPS)}`;
}

/**
 * Follow the progress of a run, `null` until its first event. Pass `null` to follow nothing.
 * Lets go of the connection while the tab is hidden: browsers allow only six at a time.
 */
export function useRunProgress(runId: string | null): RunProgress | null {
  const [latest, setLatest] = useState<{ runId: string; progress: RunProgress } | null>(null);

  useEffect(() => {
    if (runId === null) return;
    let stop: (() => void) | null = null;
    let timer = 0;
    const start = () => {
      const events: AgentEvent[] = [];
      stop = followRun(
        runId,
        (event) => {
          events.push(event);
          if (timer !== 0) return;
          timer = window.setTimeout(() => {
            timer = 0;
            setLatest({ runId, progress: progressOf(events) });
          }, LOOK_MS);
        },
        () => undefined,
      );
    };
    const pause = () => {
      stop?.();
      stop = null;
      window.clearTimeout(timer);
      timer = 0;
    };
    const onVisible = () => {
      if (document.hidden) pause();
      else if (stop === null) start();
    };
    onVisible();
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      pause();
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, [runId]);

  return latest?.runId === runId ? latest.progress : null;
}
