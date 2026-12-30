import { useEffect, useState } from "react";
import { Link } from "react-router";
import { ApiError, getHealth, getRunGraph } from "../../api/client";
import type { AgentEvent } from "../../api/events";
import type { RunGraph } from "../../api/graph";
import { getRuns } from "../../api/runs";
import { followRun, type StreamStatus } from "../../api/stream";
import { useBackend } from "../../backend/context";
import { DEMO_GRAPH, DEMO_RUN_ID } from "../../demo/demoRun";
import { timeOf } from "../../lib/runState";
import { ProblemPanel } from "../ProblemPanel";
import { RunMap } from "../RunMap";
import { CancelRun } from "./CancelRun";

/** An event older than this on arrival is the past of the run, not something happening now. */
const STALE_MS = 4000;
/** How long the past is gathered before it is shown in one go. */
const GATHER_MS = 40;

const STATUS_TEXT: Partial<Record<StreamStatus, string>> = {
  connecting: "Connecting to the backend",
  live: "Live",
  reconnecting: "Connection lost, reconnecting",
  ended: "Run over",
};

interface Followed {
  events: AgentEvent[];
  /** `seq` of the first event seen as it happened. */
  freshFrom: number;
}

interface BackendRunProps {
  runId: string;
  /** Follow the run again from its start. */
  onRetry: () => void;
}

/** A run of the backend, followed through its event stream. */
export function BackendRun({ runId, onRetry }: BackendRunProps) {
  const [graph, setGraph] = useState<RunGraph>(DEMO_GRAPH);
  const [{ events, freshFrom }, setFollowed] = useState<Followed>({ events: [], freshFrom: 0 });
  const [status, setStatus] = useState<StreamStatus>("connecting");
  const [error, setError] = useState<unknown>(null);
  const [documentId, setDocumentId] = useState<string | null>(null);
  const { status: backend } = useBackend();

  useEffect(() => {
    const controller = new AbortController();
    const openedAt = Date.now();
    // The stream reports connection problems, so a failed graph request only keeps the default,
    // and a failed list only the run's id as its name.
    getRunGraph(runId, controller.signal).then(setGraph, () => undefined);
    getRuns(controller.signal).then(
      (runs) => {
        setDocumentId(runs.find((run) => run.runId === runId)?.documentId ?? null);
      },
      () => undefined,
    );

    let waiting: AgentEvent[] = [];
    let timer = 0;
    let past = 0;
    const show = () => {
      window.clearTimeout(timer);
      timer = 0;
      const added = waiting;
      const from = past;
      waiting = [];
      if (added.length > 0)
        setFollowed((before) => ({ events: [...before.events, ...added], freshFrom: from }));
    };
    const stop = followRun(
      runId,
      (event) => {
        waiting.push(event);
        const at = timeOf(event);
        if (at !== null && (at < openedAt || Date.now() - at > STALE_MS)) {
          // The past comes as a burst: rendering it event by event would only flicker.
          past = event.seq + 1;
          timer ||= window.setTimeout(show, GATHER_MS);
        } else show();
      },
      (next) => {
        show();
        setStatus(next);
        if (next !== "offline") return;
        // A refused stream and an unreachable backend look the same to the browser.
        getHealth(controller.signal).then(
          () => {
            setError(new ApiError("The backend doesn't know this run", 404));
          },
          (reason: unknown) => {
            if (!controller.signal.aborted) setError(reason);
          },
        );
      },
    );
    return () => {
      window.clearTimeout(timer);
      controller.abort();
      stop();
    };
  }, [runId]);

  // Pick the run up again once the backend is back.
  const [lost, setLost] = useState(false);
  if (backend === "lost" && !lost) setLost(true);
  const back = lost && backend === "up" && status === "offline";
  useEffect(() => {
    if (back) onRetry();
  }, [back, onRetry]);

  const demo = <Link to={`/runs/${DEMO_RUN_ID}/map`}>Watch the simulated run</Link>;
  if (status === "empty")
    return (
      <div className="map-problem">
        <ProblemPanel
          level={1}
          error={
            new ApiError("the run closed before its first event, so there is nothing to show", 409)
          }
          onRetry={onRetry}
        >
          {demo}
        </ProblemPanel>
      </div>
    );
  if (error !== null)
    return (
      <div className="map-problem">
        <ProblemPanel level={1} error={error} onRetry={onRetry}>
          <Link to="/">Start a run</Link>
          {demo}
        </ProblemPanel>
      </div>
    );

  return (
    <RunMap
      graph={graph}
      events={events}
      freshFrom={freshFrom}
      clock="wall"
      runName={documentId ?? `Run ${runId}`}
      resultsTo={`/runs/${encodeURIComponent(runId)}/results`}
      controls={
        <div className="stream-status">
          <p role="status" className={`stream-${status}`}>
            {STATUS_TEXT[status]}
          </p>
          {status === "live" && <CancelRun runId={runId} />}
        </div>
      }
    />
  );
}
