import { useEffect, useMemo, useState } from "react";
import { Link, useParams } from "react-router";
import { getHealth, getRunGraph } from "../api/client";
import type { AgentEvent } from "../api/events";
import type { RunGraph } from "../api/graph";
import { cancelRun } from "../api/runs";
import { followRun, type StreamStatus } from "../api/stream";
import { useComb } from "../comb/scene";
import { RunMap } from "../components/RunMap";
import { DEMO_GRAPH, DEMO_RUN_ID, scriptDemoRun } from "../demo/demoRun";
import { useGridSelection } from "../hooks/useGridSelection";
import { selectionToSearch, type GridSelection } from "../lib/grid";

const TICK_MS = 100;

function SimulatedRun({ selection }: { selection: GridSelection }) {
  const script = useMemo(() => scriptDemoRun(selection), [selection]);
  const length = Math.ceil((script.at(-1)?.at ?? 0) / TICK_MS) * TICK_MS;
  const [clock, setClock] = useState(0);
  const [paused, setPaused] = useState(false);
  const [speed, setSpeed] = useState<1 | 4>(1);
  const over = clock >= length;

  useEffect(() => {
    if (paused || over) return;
    const timer = window.setInterval(() => {
      setClock((now) => Math.min(now + TICK_MS * speed, length));
    }, TICK_MS);
    return () => {
      window.clearInterval(timer);
    };
  }, [paused, over, speed, length]);

  const events = useMemo(
    () => script.filter(({ at }) => at <= clock).map(({ event }) => event),
    [script, clock],
  );

  return (
    <RunMap
      graph={DEMO_GRAPH}
      events={events}
      runName="Simulated run"
      controls={
        <div className="player">
          <button
            type="button"
            className="player-button"
            onClick={() => {
              if (over) setClock(0);
              setPaused(over ? false : !paused);
            }}
          >
            {over ? "Replay" : paused ? "Play" : "Pause"}
          </button>
          <button
            type="button"
            className="player-button"
            aria-label={`Playback speed ${String(speed)} times`}
            onClick={() => {
              setSpeed(speed === 1 ? 4 : 1);
            }}
          >
            {speed}×
          </button>
          <input
            type="range"
            aria-label="Position in the run"
            min={0}
            max={length}
            step={TICK_MS}
            value={clock}
            onChange={(event) => {
              setClock(Number(event.target.value));
            }}
          />
          <Link
            className={over ? "player-button player-next" : "player-button"}
            to={`/runs/${DEMO_RUN_ID}/results${selectionToSearch(selection)}`}
          >
            See results
          </Link>
        </div>
      }
    />
  );
}

/** Asks once more before stopping the run, since what it has done so far is lost. */
function CancelRun({ runId }: { runId: string }) {
  const [asking, setAsking] = useState(false);
  const [cancelling, setCancelling] = useState(false);
  const [error, setError] = useState<string | null>(null);
  if (error !== null) return <p role="alert">{error}</p>;
  if (!asking)
    return (
      <div className="cancel-run">
        <button
          type="button"
          className="player-button"
          onClick={() => {
            setAsking(true);
          }}
        >
          Cancel the run
        </button>
      </div>
    );
  return (
    <div className="cancel-run" role="group" aria-label="Cancel the run and lose its results?">
      <button
        type="button"
        className="player-button player-next"
        disabled={cancelling}
        onClick={() => {
          setCancelling(true);
          // The stream then ends, which removes these buttons.
          cancelRun(runId).catch((reason: unknown) => {
            setError(reason instanceof Error ? reason.message : String(reason));
          });
        }}
      >
        {cancelling ? "Cancelling" : "Stop and lose the results"}
      </button>
      <button
        type="button"
        className="player-button"
        disabled={cancelling}
        onClick={() => {
          setAsking(false);
        }}
      >
        Keep going
      </button>
    </div>
  );
}

/** `unknown`: the backend answers, but has no such run. */
type RunStatus = StreamStatus | "unknown";

const STATUS_TEXT: Record<RunStatus, string> = {
  connecting: "Connecting to the backend",
  live: "Live",
  reconnecting: "Connection lost, reconnecting",
  ended: "Run over",
  empty: "The backend closed the stream before the first event.",
  unknown: "The backend doesn't know this run.",
  offline: "Can't reach the backend. Start it with make dev, then reload.",
};

function BackendRun({ runId }: { runId: string }) {
  const [graph, setGraph] = useState<RunGraph>(DEMO_GRAPH);
  const [events, setEvents] = useState<AgentEvent[]>([]);
  const [status, setStatus] = useState<RunStatus>("connecting");

  useEffect(() => {
    const controller = new AbortController();
    // The stream reports connection problems, so a failed graph request only keeps the default.
    getRunGraph(runId, controller.signal).then(setGraph, () => undefined);
    const stop = followRun(
      runId,
      (event) => {
        setEvents((previous) => [...previous, event]);
      },
      (next) => {
        setStatus(next);
        if (next !== "offline") return;
        // A refused stream and an unreachable backend look the same to the browser.
        getHealth(controller.signal).then(
          () => {
            setStatus("unknown");
          },
          () => undefined,
        );
      },
    );
    return () => {
      controller.abort();
      stop();
    };
  }, [runId]);

  return (
    <RunMap
      graph={graph}
      events={events}
      runName={`Run ${runId}`}
      controls={
        <div className="stream-status">
          <p role="status">
            {STATUS_TEXT[status]}
            {status === "ended" && events.at(-1)?.type === "result" && (
              <Link
                className="player-button player-next"
                to={`/runs/${encodeURIComponent(runId)}/results`}
              >
                See results
              </Link>
            )}
            {["empty", "offline", "unknown"].includes(status) && (
              <Link to={`/runs/${DEMO_RUN_ID}/map`}>Watch the simulated run</Link>
            )}
          </p>
          {status === "live" && <CancelRun runId={runId} />}
        </div>
      }
    />
  );
}

/** Live map of one run: the simulation for the demo id, the backend's event stream otherwise. */
export function AgentMapPage() {
  useComb("night");
  const { runId = DEMO_RUN_ID } = useParams();
  const selection = useGridSelection();
  return (
    <>
      <title>Live map · RAG Hive</title>
      {runId === DEMO_RUN_ID ? (
        <SimulatedRun key={selectionToSearch(selection)} selection={selection} />
      ) : (
        <BackendRun key={runId} runId={runId} />
      )}
    </>
  );
}
