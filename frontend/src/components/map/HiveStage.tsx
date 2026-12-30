import { useMemo } from "react";
import type { AgentEvent } from "../../api/events";
import type { RunGraph } from "../../api/graph";
import { useWidth } from "../../hooks/useWidth";
import { pipelineLabel } from "../../lib/grid";
import { pipelineOf, type RunState } from "../../lib/runState";
import { HexButton } from "../HexButton";
import { Flights } from "./Flights";
import { hiveLayout } from "./hiveLayout";
import { shortDetail, STATUS_WORDS, type StageView } from "./stages";
import { WaitingComb } from "./WaitingComb";

/** Narrowest cell with room for a word under its number. */
const ROOMY = 92;

interface HiveStageProps {
  graph: RunGraph;
  state: RunState;
  stages: readonly StageView[];
  events: readonly AgentEvent[];
  freshFrom: number;
  /** The latest event happened while watching, so changes may be animated. */
  fresh: boolean;
  selected: string | null;
  onSelect: (id: string) => void;
}

/** The colony: single agents around the comb of workers, joined by channels bees fly along. */
export function HiveStage(props: HiveStageProps) {
  const { graph, state, stages, events, freshFrom, fresh, selected, onSelect } = props;
  const [ref, measured] = useWidth();
  const count = state.workers.length;
  const width = measured || 1000;
  const layout = useMemo(() => hiveLayout(graph, count, width), [graph, count, width]);
  const { comb } = layout;
  const statusOf = new Map(stages.map(({ agent, status }) => [agent, status]));

  return (
    <div
      ref={ref}
      className={`colony ${fresh ? "" : "colony-still"} ${layout.vertical ? "colony-vertical" : ""}`}
      style={{ height: layout.height }}
    >
      <svg className="channels" width={width} height={layout.height} aria-hidden="true">
        {layout.channels.map(({ id, source, target, path, middle, angle }) => {
          // Honey runs once there is something to pass on: for the comb, from its first result.
          const flowing =
            source === "worker"
              ? state.workers.some(({ status }) => status === "done")
              : statusOf.get(source) === "done";
          const reached = statusOf.get(target) !== "waiting";
          return (
            <g
              key={id}
              className={`channel ${flowing ? "channel-full" : ""} ${reached ? "channel-reached" : ""}`}
            >
              <path d={path} />
              <path className="channel-honey" d={path} />
              <path
                className="channel-arrow"
                d="m-4-6 7 6-7 6"
                transform={`translate(${String(middle.x)} ${String(middle.y)}) rotate(${String(angle)})`}
              />
            </g>
          );
        })}
      </svg>
      {count === 0 && (
        <div
          className="colony-centre"
          style={{ left: comb.x, top: comb.y, width: comb.width, height: comb.height }}
        >
          <WaitingComb planner={statusOf.get("planner") ?? "waiting"} over={state.ended} />
        </div>
      )}
      {stages.map(({ agent, label }) => {
        const place = layout.agents.get(agent);
        if (!place) return null;
        const view = state.agents.get(agent);
        const status = view?.status ?? "waiting";
        return (
          <HexButton
            key={agent}
            {...place}
            label={`${label}: ${STATUS_WORDS[status]}. ${view?.detail ?? ""}`}
            status={status}
            progress={view?.progress ?? 0}
            selected={selected === agent}
            onSelect={onSelect}
            title={label}
            note={STATUS_WORDS[status]}
            icon={agent}
            fresh={fresh}
          />
        );
      })}
      {state.workers.map((worker, index) => {
        const place = layout.workers[index];
        if (!place) return null;
        const pipeline = pipelineOf(state, worker.id);
        const number = worker.id.replace("worker-", "");
        const recipe = pipeline ? pipelineLabel(pipeline) : "";
        return (
          <HexButton
            key={worker.id}
            {...place}
            id={worker.id}
            label={`Worker ${number}: ${STATUS_WORDS[worker.status]}. ${recipe}`}
            status={worker.status}
            progress={worker.progress}
            selected={selected === worker.id}
            onSelect={onSelect}
            title={number}
            note={place.width >= ROOMY ? shortDetail(worker) : undefined}
            fresh={fresh}
            turn={index}
          />
        );
      })}
      <Flights events={events} freshFrom={freshFrom} layout={layout} />
    </div>
  );
}
