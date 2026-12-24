import { useState, type ReactNode } from "react";
import type { AgentEvent } from "../api/events";
import type { GraphNode, RunGraph } from "../api/graph";
import { useWidth } from "../hooks/useWidth";
import { pipelineLabel, STAGES } from "../lib/grid";
import { hexLayout } from "../lib/hexLayout";
import { agentIdOf, failureGroups, foldEvents, pipelineOf, type RunState } from "../lib/runState";
import { HexButton } from "./HexButton";

const LOG_LENGTH = 40;

const STATUS_WORDS = {
  waiting: "Waiting",
  working: "Working",
  done: "Done",
  failed: "Failed",
} as const;

/** What an event says, in a few words. */
function describe(event: AgentEvent): string {
  switch (event.type) {
    case "agent_started":
      return event.task;
    case "tool_call":
      return `Calling ${event.tool}`;
    case "progress":
    case "error":
      return event.message;
    case "result":
      return event.summary;
    case "handoff":
      return `${event.reason}, over to ${event.toInstanceId ?? event.toAgent}`;
  }
}

function headline(state: RunState): string {
  if (state.fatal) return "The run stopped";
  const total = state.workers.length;
  if (total === 0) return "Reading the document";
  const finished = state.workers.filter(({ status }) => status === "done").length;
  const failed = state.workers.filter(({ status }) => status === "failed").length;
  const failures = failed > 0 ? `, ${String(failed)} failed` : "";
  return `${String(finished)} of ${String(total)} pipelines done${failures}`;
}

interface AgentColumnProps {
  nodes: GraphNode[];
  state: RunState;
  selected: string | null;
  onSelect: (id: string) => void;
}

function AgentColumn({ nodes, state, selected, onSelect }: AgentColumnProps) {
  return (
    <div className="map-agents">
      {nodes.map((node) => {
        const view = state.agents.get(node.agent);
        const status = view?.status ?? "waiting";
        return (
          <HexButton
            key={node.id}
            className="hex-agent"
            label={`${node.label}: ${STATUS_WORDS[status]}. ${view?.detail ?? ""}`}
            status={status}
            progress={view?.progress ?? 0}
            selected={selected === node.agent}
            onSelect={() => {
              onSelect(node.agent);
            }}
            title={node.label}
            note={STATUS_WORDS[status]}
          />
        );
      })}
    </div>
  );
}

function Workers({ state, selected, onSelect }: Omit<AgentColumnProps, "nodes">) {
  const [ref, width] = useWidth();
  const layout = hexLayout(state.workers.length, width, width < 420 ? 58 : 82);
  return (
    <div ref={ref} className="map-comb" style={{ height: layout.height || undefined }}>
      {state.workers.length === 0 && (
        <p className="map-comb-empty">The comb appears once the Planner picks its pipelines.</p>
      )}
      {layout.cells.map((cell, index) => {
        const worker = state.workers[index];
        if (!worker) return null;
        const pipeline = pipelineOf(state, worker.id);
        const name = pipeline ? pipelineLabel(pipeline) : "";
        return (
          <HexButton
            key={worker.id}
            className="hex-cell"
            label={`${worker.id}: ${STATUS_WORDS[worker.status]}. ${name}`}
            status={worker.status}
            progress={worker.progress}
            selected={selected === worker.id}
            onSelect={() => {
              onSelect(worker.id);
            }}
            title={worker.status === "failed" ? "✕" : worker.id.replace("worker-", "")}
            style={{
              left: cell.x,
              top: cell.y,
              width: layout.cellWidth,
              height: layout.cellHeight,
            }}
          />
        );
      })}
    </div>
  );
}

/** Why pipelines failed, one entry per reason, each leading to its workers. */
function Failures({ state, onSelect }: { state: RunState; onSelect: (id: string) => void }) {
  const groups = failureGroups(state);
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
  graph: RunGraph;
  events: readonly AgentEvent[];
  selected: string | null;
  onSelect: (id: string) => void;
  onClear: () => void;
}

function Inspector({ state, graph, events, selected, onSelect, onClear }: InspectorProps) {
  const view = selected === null ? undefined : state.agents.get(selected);
  const pipeline = selected === null ? undefined : pipelineOf(state, selected);
  const relevant = selected === null ? events : events.filter((e) => agentIdOf(e) === selected);
  const latest = relevant.slice(-LOG_LENGTH).reverse();
  const name = graph.nodes.find(({ agent }) => agent === selected)?.label ?? selected;

  return (
    <aside className="inspector" aria-label="Activity">
      <div className="inspector-head">
        <h2>{name ?? "Activity"}</h2>
        {selected !== null && (
          <button type="button" className="text-button" onClick={onClear}>
            Show all
          </button>
        )}
      </div>
      {view && (
        <p className={view.status === "failed" ? "inspector-failed" : undefined}>
          {STATUS_WORDS[view.status]}. {view.detail}
        </p>
      )}
      {view?.status === "working" && (
        <progress aria-label="Progress" value={view.progress} max={1}>
          {Math.round(view.progress * 100)}%
        </progress>
      )}
      {selected === null && <Failures state={state} onSelect={onSelect} />}
      {pipeline && view?.agent === "worker" && (
        <dl className="recipe">
          {STAGES.map((stage) => (
            <div key={stage}>
              <dt>{stage}</dt>
              <dd>{pipeline[stage]}</dd>
            </div>
          ))}
        </dl>
      )}
      {latest.length === 0 ? (
        <p>Nothing has happened yet.</p>
      ) : (
        <ol className="log">
          {latest.map((event) => (
            <li key={event.seq} className={event.type === "error" ? "log-error" : undefined}>
              {selected === null && <b>{agentIdOf(event).replace("_", " ")}</b>}
              <span>{describe(event)}</span>
            </li>
          ))}
        </ol>
      )}
    </aside>
  );
}

interface RunMapProps {
  graph: RunGraph;
  events: readonly AgentEvent[];
  /** Line above the headline, naming the run. */
  runName: string;
  /** Playback controls or connection state, under the headline. */
  controls: ReactNode;
}

/** The live map: single agents around the comb of workers, with an activity log beside it. */
export function RunMap({ graph, events, runName, controls }: RunMapProps) {
  const [selected, setSelected] = useState<string | null>(null);
  const state = foldEvents(events);
  const split = graph.nodes.findIndex(({ dynamic }) => dynamic);
  const before = split < 0 ? graph.nodes : graph.nodes.slice(0, split);
  const after = split < 0 ? [] : graph.nodes.slice(split + 1);
  const select = (id: string) => {
    setSelected((current) => (current === id ? null : id));
  };

  return (
    <section className="map-page">
      <header className="map-head">
        <div>
          <p>{runName}</p>
          <h1>{headline(state)}</h1>
          {state.fatal && (
            <p className="map-fatal" role="alert">
              {graph.nodes.find(({ agent }) => agent === state.fatal?.agent)?.label ??
                state.fatal.agent}
              : {state.fatal.detail}
            </p>
          )}
        </div>
        {controls}
      </header>
      <div className="map-body">
        <div className="map-stage">
          <AgentColumn nodes={before} state={state} selected={selected} onSelect={select} />
          <Workers state={state} selected={selected} onSelect={select} />
          <AgentColumn nodes={after} state={state} selected={selected} onSelect={select} />
        </div>
        <Inspector
          state={state}
          graph={graph}
          events={events}
          selected={selected}
          onSelect={select}
          onClear={() => {
            setSelected(null);
          }}
        />
      </div>
    </section>
  );
}
