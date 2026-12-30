import { useCallback, useMemo, useState } from "react";
import { Link, useParams } from "react-router";
import { BackendRun } from "../components/map/BackendRun";
import { Player } from "../components/map/Player";
import { RunMap } from "../components/RunMap";
import { DEMO_GRAPH, DEMO_RUN_ID, scriptDemoRun } from "../demo/demoRun";
import { useGridSelection } from "../hooks/useGridSelection";
import { selectionToSearch, type GridSelection } from "../lib/grid";

function SimulatedRun({ selection }: { selection: GridSelection }) {
  const script = useMemo(() => scriptDemoRun(selection), [selection]);
  const [{ count, freshFrom }, setMoment] = useState({ count: 0, freshFrom: 0 });
  const onMove = useCallback((next: number, jumped: boolean) => {
    setMoment((before) => ({ count: next, freshFrom: jumped ? next : before.freshFrom }));
  }, []);
  const events = useMemo(() => script.slice(0, count).map(({ event }) => event), [script, count]);
  const results = `/runs/${DEMO_RUN_ID}/results${selectionToSearch(selection)}`;

  return (
    <RunMap
      graph={DEMO_GRAPH}
      events={events}
      freshFrom={freshFrom}
      clock="events"
      runName="Simulated run, with made-up scores"
      resultsTo={results}
      controls={
        <div className="map-controls">
          <Player script={script} onMove={onMove} />
          {count < script.length && (
            <Link className="player-skip" to={results}>
              Skip to the results
            </Link>
          )}
        </div>
      }
    />
  );
}

/** Live map of one run: the simulation for the demo id, the backend's event stream otherwise. */
export function AgentMapPage() {
  const { runId = DEMO_RUN_ID } = useParams();
  const selection = useGridSelection();
  const [turn, setTurn] = useState(0);
  const retry = useCallback(() => {
    setTurn((before) => before + 1);
  }, []);
  return runId === DEMO_RUN_ID ? (
    <SimulatedRun key={selectionToSearch(selection)} selection={selection} />
  ) : (
    <BackendRun key={`${runId} ${String(turn)}`} runId={runId} onRetry={retry} />
  );
}
