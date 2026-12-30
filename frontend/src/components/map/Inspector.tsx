import type { AgentEvent } from "../../api/events";
import type { RunGraph } from "../../api/graph";
import { NO_EMBEDDER, NO_RERANKER, pipelineLabel, PARTS } from "../../lib/grid";
import { agentIdOf, failureGroups, pipelineOf, type RunState } from "../../lib/runState";
import { ActivityLog } from "./ActivityLog";
import { Elapsed, type RunClock } from "./Elapsed";
import { nameOf, STAGE_INFO, STATUS_WORDS, type StageView } from "./stages";

/** Why pipelines failed, one entry per reason, each leading to its workers. */
function Failures({ state, onSelect }: { state: RunState; onSelect: (id: string) => void }) {
  // The reason that stopped the run is already said above the map.
  const groups = failureGroups(state).filter(({ reason }) => reason !== state.fatal?.detail);
  if (groups.length === 0) return null;
  return (
    <section className="failures" aria-label="Failures">
      {groups.map(({ reason, workers }) => (
        <details key={reason}>
          <summary>
            <b>{workers.length} failed:</b> {reason}
          </summary>
          <ul>
            {workers.map(({ id }) => {
              const pipeline = pipelineOf(state, id);
              return (
                <li key={id}>
                  <button
                    type="button"
                    onClick={() => {
                      onSelect(id);
                    }}
                  >
                    {pipeline ? pipelineLabel(pipeline) : id}
                  </button>
                </li>
              );
            })}
          </ul>
        </details>
      ))}
    </section>
  );
}

interface InspectorProps {
  state: RunState;
  stages: readonly StageView[];
  graph: RunGraph;
  events: readonly AgentEvent[];
  selected: string | null;
  clock: RunClock;
  fresh: boolean;
  onSelect: (id: string) => void;
  onClear: () => void;
}

/** What a single agent is for, where it stands, and the recipe it tries. */
function Picked({ state, stages, selected, clock }: InspectorProps & { selected: string }) {
  const view = state.agents.get(selected);
  const agent = view?.agent ?? stages.find((stage) => stage.agent === selected)?.agent;
  const pipeline = view?.agent === "worker" ? pipelineOf(state, selected) : undefined;
  const status = view?.status ?? "waiting";
  return (
    <div className="picked">
      {agent && <p className="picked-job">{STAGE_INFO[agent].job}</p>}
      <p className={`picked-status picked-${status}`}>
        {STATUS_WORDS[status]}.{" "}
        {status === "stopped"
          ? "The run ended before it was done."
          : (view?.detail ?? "It begins when the steps before it are over.")}
      </p>
      {status === "working" && (
        <progress aria-label="Progress" value={view?.progress} max={1}>
          {Math.round((view?.progress ?? 0) * 100)}%
        </progress>
      )}
      {status === "failed" && !state.fatal && <p>The other pipelines go on without it.</p>}
      <dl className="inspector-recipe">
        {view && view.startedAt !== null && status !== "waiting" && (
          <div>
            <dt>time spent</dt>
            <dd>
              <Elapsed
                since={view.startedAt}
                until={view.endedAt}
                lastAt={state.lastAt}
                clock={clock}
              />
            </dd>
          </div>
        )}
        {pipeline &&
          PARTS.map((part) => {
            const missing = [NO_EMBEDDER, NO_RERANKER].includes(pipeline[part]);
            return (
              <div key={part}>
                <dt>{part}</dt>
                <dd className={missing ? "recipe-none" : undefined}>
                  {missing ? "none" : pipeline[part]}
                </dd>
              </div>
            );
          })}
      </dl>
    </div>
  );
}

/** The panel beside the map: everything that happened, or all about the agent picked. */
export function Inspector(props: InspectorProps) {
  const { state, graph, events, selected, fresh, onSelect, onClear } = props;
  const relevant =
    selected === null ? events : events.filter((event) => agentIdOf(event) === selected);
  return (
    <aside
      className={selected === null ? "inspector" : "inspector inspector-picked"}
      aria-label="Activity"
    >
      <div className="inspector-head">
        <h2>{selected === null ? "Activity" : nameOf(selected, graph)}</h2>
        {selected !== null && (
          <button type="button" className="text-button" onClick={onClear}>
            Show all
          </button>
        )}
      </div>
      {selected === null ? (
        <>
          <p className="inspector-hint">Pick a cell to see what it is for and how it is doing.</p>
          <Failures state={state} onSelect={onSelect} />
        </>
      ) : (
        <Picked {...props} selected={selected} />
      )}
      <ActivityLog
        key={selected}
        events={relevant}
        graph={graph}
        start={state.startedAt}
        fresh={fresh}
      />
    </aside>
  );
}
