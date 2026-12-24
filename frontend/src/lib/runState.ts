/** Folds a run's event stream into what the live map shows. Pure, so any moment can be replayed. */
import type { AgentEvent, AgentName } from "../api/events";
import type { JsonValue } from "../api/json";
import { NO_EMBEDDER, STAGES, type Pipeline } from "./grid";

/** Where an agent stands. */
export type AgentStatus = "waiting" | "working" | "done" | "failed";

/** One agent instance as shown on the map. */
export interface AgentView {
  /** Instance id for workers, role name for the others. */
  id: string;
  agent: AgentName;
  status: AgentStatus;
  /** Completion between 0 and 1. */
  progress: number;
  /** What it is doing, produced, or failed on. */
  detail: string;
}

/** Everything the map needs at one point of the stream. */
export interface RunState {
  agents: ReadonlyMap<string, AgentView>;
  /** Worker views in worker order, including planned workers that have not started. */
  workers: readonly AgentView[];
  /** Pipelines from the Planner's result; `worker-<n>` runs the n-th one. */
  pipelines: readonly Pipeline[];
  /** True once the Reporter finished or an agent failed for good. */
  ended: boolean;
}

/** Id of the agent instance an event belongs to. */
export function agentIdOf(event: AgentEvent): string {
  return event.agentInstanceId ?? event.agent;
}

/** True when nothing can follow this event: the Reporter's result, or a fatal error. */
export function isTerminal(event: AgentEvent): boolean {
  if (event.type === "error") return !event.recoverable && event.agent !== "worker";
  return event.type === "result" && event.agent === "reporter";
}

/** Read pipelines out of a Planner result. Its `data` is free-form JSON, so check every field. */
export function pipelinesFromPlan(data: Record<string, JsonValue>): Pipeline[] {
  const configs = data.configs;
  if (!Array.isArray(configs)) return [];
  return configs.flatMap((config) => {
    if (typeof config !== "object" || config === null || Array.isArray(config)) return [];
    const { id, parser, chunker, retriever } = config;
    const embedder = config.embedder ?? NO_EMBEDDER;
    if (
      typeof id !== "string" ||
      typeof parser !== "string" ||
      typeof chunker !== "string" ||
      typeof embedder !== "string" ||
      typeof retriever !== "string"
    )
      return [];
    return [{ id, parser, chunker, embedder, retriever }];
  });
}

function advance(previous: AgentView, event: AgentEvent): AgentView {
  switch (event.type) {
    case "agent_started":
      return { ...previous, status: "working", detail: event.task };
    case "tool_call":
      return { ...previous, detail: `Calling ${event.tool}` };
    case "progress":
      return {
        ...previous,
        detail: event.message,
        progress: event.fraction ?? previous.progress,
      };
    case "result":
      return { ...previous, status: "done", progress: 1, detail: event.summary };
    case "error":
      return { ...previous, status: "failed", detail: event.message };
    case "handoff":
      return previous;
  }
}

function workerNumber(id: string): number {
  return Number(/(\d+)$/.exec(id)?.[1] ?? 0);
}

/** Fold events, in `seq` order, into the state after the last one. */
export function foldEvents(events: readonly AgentEvent[]): RunState {
  const agents = new Map<string, AgentView>();
  let pipelines: Pipeline[] = [];
  let ended = false;

  for (const event of events) {
    const id = agentIdOf(event);
    const previous = agents.get(id) ?? {
      id,
      agent: event.agent,
      status: "waiting",
      progress: 0,
      detail: "",
    };
    agents.set(id, advance(previous, event));
    if (event.type === "result" && event.agent === "planner") {
      pipelines = pipelinesFromPlan(event.data);
      pipelines.forEach((_, index) => {
        const worker = `worker-${String(index + 1)}`;
        if (!agents.has(worker))
          agents.set(worker, {
            id: worker,
            agent: "worker",
            status: "waiting",
            progress: 0,
            detail: "Waiting for its turn",
          });
      });
    }
    ended ||= isTerminal(event);
  }

  const workers = [...agents.values()]
    .filter((view) => view.agent === "worker")
    .sort((a, b) => workerNumber(a.id) - workerNumber(b.id));
  return { agents, workers, pipelines, ended };
}

/** The pipeline a worker runs: `worker-<n>` takes the n-th config of the plan. */
export function pipelineOf(state: RunState, workerId: string): Pipeline | undefined {
  return state.pipelines[workerNumber(workerId) - 1];
}

/** The pipeline as JSON, the way the simulated Planner reports it. */
export function pipelineToJson(pipeline: Pipeline): Record<string, JsonValue> {
  return Object.fromEntries([
    ["id", pipeline.id],
    ...STAGES.map((stage) => [stage, pipeline[stage]] as const),
  ]);
}
