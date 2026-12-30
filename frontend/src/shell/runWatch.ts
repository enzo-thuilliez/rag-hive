/** Knows which runs exist, and notices when one ends while another page is open. */
import { useEffect, useRef, useState } from "react";
import { getRuns, type RunItem, type RunStatus } from "../api/runs";
import { useBackend } from "../backend/context";
import { toast, type ToastContent } from "../toasts/store";

const EVERY_MS = 4000;
const listeners = new Set<() => void>();

/** Say that the runs changed, for instance after starting or cancelling one. */
export function runsChanged(): void {
  for (const listener of listeners) listener();
}

function ending({ runId, documentId }: RunItem, status: RunStatus): ToastContent {
  const run = `/runs/${encodeURIComponent(runId)}`;
  switch (status) {
    case "finished":
      return {
        kind: "done",
        title: "The run is over",
        text: `${documentId} has its ranking.`,
        action: { label: "See results", to: `${run}/results` },
      };
    case "failed":
      return {
        kind: "failed",
        title: "The run stopped",
        text: `${documentId} has no ranking. The live map says why.`,
        action: { label: "Open the live map", to: `${run}/map` },
      };
    default:
      return { kind: "info", title: "Run cancelled", text: documentId };
  }
}

/**
 * The runs of the backend, latest first. Asks again only while one is going on. A run that ends
 * gets a toast, unless `watched` says its own page is open.
 */
export function useRuns(watched: string | null): readonly RunItem[] {
  const { status, epoch } = useBackend();
  const [runs, setRuns] = useState<readonly RunItem[]>([]);
  const [turn, setTurn] = useState(0);
  const running = runs.some((run) => run.status === "running");

  useEffect(() => {
    const again = () => {
      setTurn((value) => value + 1);
    };
    listeners.add(again);
    return () => {
      listeners.delete(again);
    };
  }, []);

  useEffect(() => {
    if (status !== "up") return;
    const controller = new AbortController();
    const load = () => {
      getRuns(controller.signal).then(
        (next) => {
          setRuns((before) => {
            const same =
              before.length === next.length &&
              before.every(
                (run, index) =>
                  run.runId === next[index]?.runId && run.status === next[index].status,
              );
            return same ? before : next;
          });
        },
        // The banner already says when the backend is gone.
        () => undefined,
      );
    };
    load();
    const timer = running ? window.setInterval(load, EVERY_MS) : 0;
    return () => {
      controller.abort();
      window.clearInterval(timer);
    };
  }, [status, epoch, turn, running]);

  const seen = useRef<readonly RunItem[]>([]);
  useEffect(() => {
    for (const run of runs) {
      const was = seen.current.find(({ runId }) => runId === run.runId)?.status;
      if (was === "running" && run.status !== "running" && run.runId !== watched)
        toast(ending(run, run.status), `run-${run.runId}`);
    }
    seen.current = runs;
  }, [runs, watched]);

  return runs;
}
