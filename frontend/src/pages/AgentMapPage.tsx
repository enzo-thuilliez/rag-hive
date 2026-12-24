import { useEffect, useMemo, useState } from "react";
import { Link, useParams } from "react-router";
import { getRunGraph } from "../api/client";
import type { AgentEvent } from "../api/events";
import type { RunGraph } from "../api/graph";
import { followRun, type StreamStatus } from "../api/stream";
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

const STATUS_TEXT: Record<StreamStatus, string> = {
  connecting: "Connecting to the backend",
  live: "Live",
  reconnecting: "Connection lost, reconnecting",
  ended: "Run finished",
  empty: "The backend has no events for this run. It can't execute runs yet.",
  offline: "Can't reach the backend. Start it with make dev, then reload.",
};

function BackendRun({ runId }: { runId: string }) {
  const [graph, setGraph] = useState<RunGraph>(DEMO_GRAPH);
  const [events, setEvents] = useState<AgentEvent[]>([]);
  const [status, setStatus] = useState<StreamStatus>("connecting");

  useEffect(() => {
    const controller = new AbortController();
    // The stream reports connection problems, so a failed graph request only keeps the default.
    getRunGraph(runId, controller.signal).then(setGraph, () => undefined);
    const stop = followRun(
      runId,
      (event) => {
        setEvents((previous) => [...previous, event]);
      },
      setStatus,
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
        <p className="stream-status" role="status">
          {STATUS_TEXT[status]}
          {(status === "empty" || status === "offline") && (
            <Link to={`/runs/${DEMO_RUN_ID}/map`}>Watch the simulated run</Link>
          )}
        </p>
      }
    />
  );
}

/** Live map of one run: the simulation for the demo id, the backend's event stream otherwise. */
export function AgentMapPage() {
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
