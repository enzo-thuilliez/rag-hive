/** The words of the live map: what each agent is for, what it is doing, and what comes next. */
import type { AgentEvent, AgentName } from "../../api/events";
import type { RunGraph } from "../../api/graph";
import { CANCELLED, type AgentStatus, type AgentView, type RunState } from "../../lib/runState";

/** What to say about an agent role. */
export interface StageInfo {
  /** Name of the step in the strip. */
  step: string;
  /** Headline while it works. */
  headline: string;
  /** What it is for, for someone who has never seen one. */
  job: string;
  /** The same in a few words, after "Next:". */
  next: string;
}

/** Every step of a run, by the agent in charge. */
export const STAGE_INFO: Record<AgentName, StageInfo> = {
  profiler: {
    step: "Profile",
    headline: "Reading the document",
    job: "Measures the PDF: its pages, how much text they hold, and whether there are tables, images, columns or scans.",
    next: "the Profiler measures the document",
  },
  planner: {
    step: "Plan",
    headline: "Choosing the pipelines",
    job: "Picks the pipelines worth trying on this document. A pipeline is one way to read, cut, index and search it.",
    next: "the Planner chooses which pipelines to try",
  },
  qa_generator: {
    step: "Questions",
    headline: "Preparing the questions",
    job: "Prepares questions whose answers are known, so that every pipeline sits the same exam.",
    next: "the QA Generator prepares the questions",
  },
  worker: {
    step: "Try pipelines",
    headline: "Trying the pipelines",
    job: "Builds one pipeline, then searches the document with every question.",
    next: "each pipeline is tried on the same questions",
  },
  judge: {
    step: "Judge",
    headline: "Scoring the pipelines",
    job: "Checks what each pipeline found against the right passages, and scores it.",
    next: "the Judge scores what each pipeline found",
  },
  reporter: {
    step: "Report",
    headline: "Ranking the pipelines",
    job: "Ranks the pipelines by score and sums up the result.",
    next: "the Reporter ranks them",
  },
};

/** A status in one word, so it never rests on colour alone. */
export const STATUS_WORDS: Record<AgentStatus, string> = {
  waiting: "Waiting",
  working: "Working",
  done: "Done",
  failed: "Failed",
  stopped: "Stopped",
};

/** One step of the run. For the workers, all of them together. */
export interface StageView {
  agent: AgentName;
  label: string;
  status: AgentStatus;
  startedAt: number | null;
  endedAt: number | null;
}

/** How the workers stand, counted. */
export interface WorkerCount {
  total: number;
  working: number;
  done: number;
  failed: number;
  waiting: number;
}

/** Count the workers by status. */
export function countWorkers(state: RunState): WorkerCount {
  const count = (status: AgentStatus) =>
    state.workers.filter((worker) => worker.status === status).length;
  return {
    total: state.workers.length,
    working: count("working"),
    done: count("done"),
    failed: count("failed"),
    waiting: count("waiting"),
  };
}

function workersStatus(state: RunState): AgentStatus {
  const { total, working, done, failed, waiting } = countWorkers(state);
  if (state.fatal?.agent === "worker") return "failed";
  if (total === 0 || waiting === total) return "waiting";
  if (done + failed === total) return done === 0 ? "failed" : "done";
  return working === 0 && state.ended ? "stopped" : "working";
}

/** Every step of the run in order, with where it stands. */
export function stageViews(graph: RunGraph, state: RunState): StageView[] {
  return graph.nodes.map(({ agent, label, dynamic }) => {
    if (!dynamic) {
      const view = state.agents.get(agent);
      return {
        agent,
        label,
        status: view?.status ?? "waiting",
        startedAt: view?.startedAt ?? null,
        endedAt: view?.endedAt ?? null,
      };
    }
    const status = workersStatus(state);
    const known = (times: (number | null)[]) => times.filter((time) => time !== null);
    const starts = known(state.workers.map(({ startedAt }) => startedAt));
    const ends = known(state.workers.map(({ endedAt }) => endedAt));
    return {
      agent,
      label,
      status,
      startedAt: starts.length > 0 ? Math.min(...starts) : null,
      endedAt: status !== "working" && ends.length > 0 ? Math.max(...ends) : null,
    };
  });
}

/** Index of the step going on, or of the one about to begin. Past the end once all are done. */
export function currentStage(stages: readonly StageView[]): number {
  const working = stages.findLastIndex(({ status }) => status !== "waiting" && status !== "done");
  return working >= 0 ? working : stages.findLastIndex(({ status }) => status === "done") + 1;
}

/** The headline of the page. */
export function headline(state: RunState, stage: StageView | undefined): string {
  if (state.cancelled) return "Run cancelled";
  if (state.fatal) return "The run stopped";
  if (state.ended) return "The ranking is ready";
  if (stage && stage.agent !== "worker" && stage.status === "working")
    return STAGE_INFO[stage.agent].headline;
  const { total, done, failed } = countWorkers(state);
  if (total === 0) return stage ? STAGE_INFO[stage.agent].headline : "Reading the document";
  const failures = failed > 0 ? `, ${String(failed)} failed` : "";
  return `${String(done)} of ${String(total)} pipelines done${failures}`;
}

const plural = (count: number, one: string, many: string) =>
  `${String(count)} ${count === 1 ? one : many}`;

/** What is happening right now, in one sentence. */
export function nowSentence(state: RunState, stage: StageView | undefined): string {
  if (!stage) return "The last step is done.";
  if (stage.agent === "worker" && state.workers.length > 0) {
    const { working, waiting } = countWorkers(state);
    if (working === 0)
      return waiting > 0 ? "The next pipelines are about to start." : "Every pipeline was tried.";
    const queue =
      waiting > 0 ? `, ${plural(waiting, "waits for its turn", "wait for their turn")}` : "";
    return `${plural(working, "pipeline is being tried", "pipelines are being tried")}${queue}.`;
  }
  const view = state.agents.get(stage.agent);
  if (view?.status !== "working") return `The ${stage.label} is about to start.`;
  const end = /[.!?]$/.test(view.detail) ? "" : ".";
  return `${view.detail}${end}`;
}

/** Id of an agent as a person would say it: `worker-3` is Worker 3. */
export function nameOf(id: string, graph: RunGraph): string {
  const number = /^worker-(\d+)$/.exec(id)?.[1];
  if (number !== undefined) return `Worker ${number}`;
  return graph.nodes.find(({ agent, dynamic }) => agent === id && !dynamic)?.label ?? id;
}

/** What an event says, in a few words. Tool calls are shown apart, so only their tool is named. */
export function describe(event: AgentEvent, graph: RunGraph): string {
  switch (event.type) {
    case "agent_started":
      return event.task;
    case "tool_call":
      return event.tool;
    case "progress":
      // The n-th config of the plan is the one worker n tries.
      return event.message.replace(/\bcfg-(\d+)\b/g, "pipeline $1");
    case "error":
      return event.message === CANCELLED ? "The run was cancelled" : event.message;
    case "result":
      return event.summary;
    case "handoff": {
      const to = event.toInstanceId ?? event.toAgent;
      const next = to === "worker" ? "the workers" : `the ${nameOf(to, graph)}`;
      return `${event.reason}, over to ${next}`;
    }
  }
}

/** The step a worker is at, when it fits in a cell. */
export function shortDetail({ status, detail }: AgentView): string {
  const [phase = ""] = detail.split(":");
  return status === "working" && phase !== "" && phase.length <= 10 ? phase : STATUS_WORDS[status];
}
