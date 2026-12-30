/** Folds a run's event stream into what the live map shows. Pure, so any moment can be replayed. */
import type { AgentEvent, AgentName } from "../api/events";
import type { JsonValue } from "../api/json";
import { NO_EMBEDDER, NO_RERANKER, STAGES, type Pipeline } from "./grid";

/** Where an agent stands. `stopped`: the run ended around it, without a failure of its own. */
export type AgentStatus = "waiting" | "working" | "done" | "failed" | "stopped";

/** Message of the last event of a cancelled run (`CANCELLED` in `runs/manager.py`). */
export const CANCELLED = "cancelled from the dashboard";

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
  /** When its first event happened, in epoch milliseconds. */
  startedAt: number | null;
  /** When it finished, failed or was stopped. */
  endedAt: number | null;
}

/** Everything the map needs at one point of the stream. */
export interface RunState {
  agents: ReadonlyMap<string, AgentView>;
  /** Worker views in worker order, including planned workers that have not started. */
  workers: readonly AgentView[];
  /** Pipelines from the Planner's result; `worker-<n>` runs the n-th one. */
  pipelines: readonly Pipeline[];
  /** The agent whose failure stopped the run, if one did. */
  fatal: AgentView | null;
  /** True once the Reporter finished or an agent failed for good. */
  ended: boolean;
  /** True when someone stopped the run. `fatal` is then null: nothing broke. */
  cancelled: boolean;
  /** Time of the first event, in epoch milliseconds. */
  startedAt: number | null;
  /** Time of the latest event. */
  lastAt: number | null;
}

/** Id of the agent instance an event belongs to. */
export function agentIdOf(event: AgentEvent): string {
  return event.agentInstanceId ?? event.agent;
}

/** When an event happened, in epoch milliseconds, or null when it doesn't say. */
export function timeOf(event: AgentEvent): number | null {
  const time = Date.parse(event.timestamp);
  return Number.isNaN(time) ? null : time;
}

/** True when nothing can follow this event: the Reporter's result, or a fatal error. */
export function isTerminal(event: AgentEvent): boolean {
  if (event.type === "error") return !event.recoverable;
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
    const reranker = config.reranker ?? NO_RERANKER;
    if (
      typeof id !== "string" ||
      typeof parser !== "string" ||
      typeof chunker !== "string" ||
      typeof embedder !== "string" ||
      typeof retriever !== "string" ||
      typeof reranker !== "string"
    )
      return [];
    return [{ id, parser, chunker, embedder, retriever, reranker }];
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
      return {
        ...previous,
        status: "done",
        progress: 1,
        detail: event.summary,
        endedAt: timeOf(event),
      };
    case "error":
      return { ...previous, status: "failed", detail: event.message, endedAt: timeOf(event) };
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
  let fatal: AgentView | null = null;
  let cancelled = false;
  let startedAt: number | null = null;
  let lastAt: number | null = null;

  for (const event of events) {
    const id = agentIdOf(event);
    lastAt = timeOf(event) ?? lastAt;
    startedAt ??= lastAt;
    const previous = agents.get(id) ?? {
      id,
      agent: event.agent,
      status: "waiting",
      progress: 0,
      detail: "",
      startedAt: null,
      endedAt: null,
    };
    agents.set(id, advance({ ...previous, startedAt: previous.startedAt ?? lastAt }, event));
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
            startedAt: null,
            endedAt: null,
          });
      });
    }
    if (isTerminal(event)) {
      ended = true;
      cancelled = event.type === "error" && event.message === CANCELLED;
      if (event.type === "error" && !cancelled) fatal = agents.get(id) ?? null;
    }
  }

  // Whoever was at work when the run ended was cut short. Cancelling is reported as the failure of
  // one of them, which it isn't.
  if (ended) {
    for (const [id, view] of agents) {
      const blamed = cancelled && view.status === "failed" && view.detail === CANCELLED;
      if (view.status === "working" || blamed)
        agents.set(id, { ...view, status: "stopped", endedAt: view.endedAt ?? lastAt });
    }
  }

  const workers = [...agents.values()]
    .filter((view) => view.agent === "worker")
    .sort((a, b) => workerNumber(a.id) - workerNumber(b.id));
  return { agents, workers, pipelines, fatal, ended, cancelled, startedAt, lastAt };
}

/** Share of a run each single agent stands for. The workers share the rest: they do most of it. */
const SINGLE_SHARE = 0.05;
const SINGLES: readonly AgentName[] = ["profiler", "planner", "qa_generator", "judge", "reporter"];

/**
 * Share of the work finished, from 0 to 1. It counts work, not time, so it says nothing about how
 * long is left. A failed worker counts as finished: nothing more will come from it.
 */
export function progressOf(state: RunState): number {
  const singles = SINGLES.reduce((sum, name) => sum + (state.agents.get(name)?.progress ?? 0), 0);
  const workers = state.workers.reduce(
    (sum, { status, progress }) => sum + (status === "failed" ? 1 : progress),
    0,
  );
  const tried = state.workers.length === 0 ? 0 : workers / state.workers.length;
  return singles * SINGLE_SHARE + tried * (1 - SINGLES.length * SINGLE_SHARE);
}

/** A trip between two agents that an event stands for. */
export interface Flight {
  /** Agent ids, as `agentIdOf` gives them. */
  from: string;
  to: string;
  /** Whether something finished is carried, rather than an order to begin. */
  loaded: boolean;
}

/** The trip an event stands for, if any. Workers report to the Judge when they finish. */
export function flightOf(event: AgentEvent): Flight | null {
  const id = agentIdOf(event);
  if (event.agent === "worker") {
    if (event.type === "agent_started") return { from: "qa_generator", to: id, loaded: false };
    if (event.type === "result") return { from: id, to: "judge", loaded: true };
    return null;
  }
  // The trips to the workers leave when each one starts.
  if (event.type !== "handoff" || event.toAgent === "worker") return null;
  return { from: id, to: event.toInstanceId ?? event.toAgent, loaded: true };
}

/** The pipeline a worker runs: `worker-<n>` takes the n-th config of the plan. */
export function pipelineOf(state: RunState, workerId: string): Pipeline | undefined {
  return state.pipelines[workerNumber(workerId) - 1];
}

/** Workers that failed for the same reason. */
export interface FailureGroup {
  reason: string;
  workers: AgentView[];
}

/** Group the failed workers by reason, most frequent first: one cause often fails many. */
export function failureGroups(state: RunState): FailureGroup[] {
  const groups = new Map<string, AgentView[]>();
  for (const worker of state.workers) {
    if (worker.status === "failed")
      groups.set(worker.detail, [...(groups.get(worker.detail) ?? []), worker]);
  }
  return [...groups]
    .map(([reason, workers]) => ({ reason, workers }))
    .sort((a, b) => b.workers.length - a.workers.length);
}

/** The pipeline as JSON, the way the simulated Planner reports it. */
export function pipelineToJson(pipeline: Pipeline): Record<string, JsonValue> {
  return Object.fromEntries([
    ["id", pipeline.id],
    ...STAGES.map((stage) => [stage, pipeline[stage]] as const),
  ]);
}
