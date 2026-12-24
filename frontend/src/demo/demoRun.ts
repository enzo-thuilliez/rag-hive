/**
 * A simulated run, for exploring the dashboard before the backend can start real ones.
 *
 * It speaks the real event contract, so the live map renders it exactly like an SSE stream.
 * Every score comes from the made-up odds below: nothing here says anything about how these
 * components really perform.
 */
import type { AgentEvent, AgentName, BaseEvent } from "../api/events";
import type { RunGraph } from "../api/graph";
import { buildPipelines, pipelineLabel, type GridSelection, type Pipeline } from "../lib/grid";
import { hash01 } from "../lib/random";
import { pipelineToJson } from "../lib/runState";

/** Run id that plays the simulation instead of calling the backend. */
export const DEMO_RUN_ID = "demo";

/** Kinds of question in the simulated set, with how many of each. */
export const QUESTION_KINDS = [
  ["factual", 14],
  ["table", 10],
  ["definition", 8],
  ["procedural", 8],
] as const;

/** One kind of question. */
export type QuestionKind = (typeof QUESTION_KINDS)[number][0];

/** One simulated question. Each has a single relevant passage. */
export interface DemoQuestion {
  id: string;
  kind: QuestionKind;
}

/** The 40 simulated questions, grouped by kind. */
export const DEMO_QUESTIONS: readonly DemoQuestion[] = QUESTION_KINDS.flatMap(([kind, count]) =>
  Array.from({ length: count }, (_, index) => ({ id: `${kind}-${String(index + 1)}`, kind })),
);

/** What one pipeline achieved in the simulation. */
export interface DemoOutcome {
  pipeline: Pipeline;
  /** Rank of the relevant passage per question, null when missed. Empty when the run failed. */
  ranks: (number | null)[];
  /** Seconds to parse, chunk, embed and index the document. */
  indexSeconds: number;
  /** Milliseconds to retrieve for one question. */
  queryMs: number;
  error: string | null;
}

const ODDS: Record<string, number> = {
  pypdf: -0.07,
  pdfplumber: 0,
  pymupdf: 0.02,
  docling: 0.06,
  fixed: -0.05,
  recursive: 0,
  markdown: 0.02,
  "parent-child": 0.06,
  bm25: -0.03,
  dense: 0,
  hybrid: 0.07,
};

const PARSE_SECONDS: Record<string, number> = {
  pypdf: 9,
  pdfplumber: 58,
  pymupdf: 4,
  docling: 210,
};

const TABLE_BONUS: Record<string, number> = { docling: 0.16, pdfplumber: 0.08, pypdf: -0.12 };

const odds = (name: string) => ODDS[name] ?? 0;

/** Rank of the passage: the smallest r for which the odds of a hit by rank r cover the draw. */
function simulateRank(pipeline: Pipeline, question: DemoQuestion): number | null {
  const { parser, chunker, retriever } = pipeline;
  const chance =
    0.13 +
    odds(parser) +
    odds(chunker) +
    odds(retriever) +
    (question.kind === "table" ? (TABLE_BONUS[parser] ?? 0) - 0.08 : 0);
  // Questions are hard or easy for everyone, plus some noise of the pipeline's own.
  const draw =
    0.65 * hash01(`q:${question.id}`) +
    0.35 * hash01(`${parser}/${chunker}/${retriever}/${question.id}`);
  const rank = Math.ceil(Math.log(1 - draw) / Math.log(1 - Math.max(chance, 0.03)));
  return rank > 10 ? null : Math.max(1, rank);
}

function simulateOutcome(pipeline: Pipeline): DemoOutcome {
  const { parser, chunker, retriever } = pipeline;
  const noise = hash01(`time:${pipelineLabel(pipeline)}`);
  const failed = parser === "docling" && chunker === "markdown" && retriever === "dense";
  return {
    pipeline,
    ranks: failed ? [] : DEMO_QUESTIONS.map((question) => simulateRank(pipeline, question)),
    indexSeconds:
      (PARSE_SECONDS[parser] ?? 10) + (retriever === "bm25" ? 2 : 74) + Math.round(noise * 12),
    queryMs: Math.round((retriever === "bm25" ? 6 : retriever === "dense" ? 41 : 52) + noise * 9),
    error: failed ? "Simulated failure: out of memory while embedding chunks" : null,
  };
}

/** Outcomes for every pipeline of the grid, in plan order. Same grid, same outcomes. */
export function simulateOutcomes(selection: GridSelection): DemoOutcome[] {
  return buildPipelines(selection).map(simulateOutcome);
}

/** The workflow topology, as `GET /api/runs/{runId}/graph` serves it. */
export const DEMO_GRAPH: RunGraph = {
  runId: DEMO_RUN_ID,
  nodes: [
    { id: "profiler", agent: "profiler", label: "Profiler", dynamic: false },
    { id: "planner", agent: "planner", label: "Planner", dynamic: false },
    { id: "qa_generator", agent: "qa_generator", label: "QA Generator", dynamic: false },
    { id: "worker", agent: "worker", label: "Workers", dynamic: true },
    { id: "judge", agent: "judge", label: "Judge", dynamic: false },
    { id: "reporter", agent: "reporter", label: "Reporter", dynamic: false },
  ],
  edges: [
    { id: "profiler->planner", source: "profiler", target: "planner", kind: "handoff" },
    { id: "planner->qa_generator", source: "planner", target: "qa_generator", kind: "handoff" },
    { id: "qa_generator->worker", source: "qa_generator", target: "worker", kind: "fan_out" },
    { id: "worker->judge", source: "worker", target: "judge", kind: "fan_in" },
    { id: "judge->reporter", source: "judge", target: "reporter", kind: "handoff" },
  ],
};

/** An event and when it appears, in milliseconds of playback. */
export interface TimedEvent {
  at: number;
  event: AgentEvent;
}

type EventBody<T = AgentEvent> = T extends AgentEvent ? Omit<T, keyof BaseEvent> : never;

/** Workers that run at the same time in the simulation. */
const PARALLEL_WORKERS = 8;

const EPOCH = Date.UTC(2026, 0, 1, 9);

/** Script the whole run: every event of every agent, ordered and numbered. */
export function scriptDemoRun(selection: GridSelection): TimedEvent[] {
  const outcomes = simulateOutcomes(selection);
  const script: { at: number; agent: AgentName; instance: string | null; body: EventBody }[] = [];
  const say = (at: number, agent: AgentName, body: EventBody, instance: string | null = null) => {
    script.push({ at: Math.round(at), agent, instance, body });
  };
  const handoff = (at: number, from: AgentName, toAgent: AgentName, reason: string) => {
    say(at, from, { type: "handoff", toAgent, toInstanceId: null, reason });
  };

  say(200, "profiler", { type: "agent_started", task: "Read the shape of the document" });
  say(700, "profiler", { type: "tool_call", tool: "count_pages", arguments: {} });
  say(1300, "profiler", { type: "progress", message: "Looking for tables", fraction: 0.6 });
  handoff(1950, "profiler", "planner", "Profile ready");
  say(2000, "profiler", {
    type: "result",
    summary: "191 pages, English, has tables",
    data: { pages: 191, language: "en" },
  });
  say(2200, "planner", { type: "agent_started", task: "Pick the pipelines worth testing" });
  handoff(3350, "planner", "qa_generator", "Plan ready");
  say(3400, "planner", {
    type: "result",
    summary: `${String(outcomes.length)} pipelines to test`,
    data: { configs: outcomes.map(({ pipeline }) => pipelineToJson(pipeline)) },
  });
  say(3600, "qa_generator", { type: "agent_started", task: "Prepare the questions" });
  say(4200, "qa_generator", { type: "progress", message: "20 of 40 questions", fraction: 0.5 });
  say(4900, "qa_generator", {
    type: "result",
    summary: `${String(DEMO_QUESTIONS.length)} questions ready`,
    data: { questions: DEMO_QUESTIONS.length },
  });

  const lanes = Array.from({ length: PARALLEL_WORKERS }, (_, lane) => 5100 + lane * 160);
  outcomes.forEach(({ pipeline, ranks, error }, index) => {
    const instance = `worker-${String(index + 1)}`;
    const lane = lanes.indexOf(Math.min(...lanes));
    const start = lanes[lane] ?? 0;
    const length =
      (pipeline.parser === "docling" ? 4200 : pipeline.parser === "pdfplumber" ? 3300 : 2500) +
      hash01(`pace:${pipelineLabel(pipeline)}`) * 1500;
    const at = (share: number) => start + length * share;
    const progress = (share: number, message: string, fraction: number) => {
      say(at(share), "worker", { type: "progress", message, fraction }, instance);
    };
    say(at(0), "worker", { type: "agent_started", task: pipelineLabel(pipeline) }, instance);
    progress(0.08, `Parsing: ${pipeline.parser}`, 0.12);
    progress(0.35, `Chunking: ${pipeline.chunker}`, 0.4);
    progress(0.5, "Building the index", 0.6);
    if (error !== null) {
      say(at(0.7), "worker", { type: "error", message: error, recoverable: false }, instance);
      lanes[lane] = at(0.7) + 200;
      return;
    }
    progress(0.75, `Retrieving: ${pipeline.retriever}`, 0.82);
    const summary = `${String(ranks.length)} questions retrieved`;
    say(at(1), "worker", { type: "result", summary, data: {} }, instance);
    lanes[lane] = at(1) + 200;
  });

  const scored = outcomes.filter(({ error }) => error === null).length;
  const judge = Math.max(...lanes) + 300;
  say(judge, "judge", { type: "agent_started", task: "Score every pipeline" });
  say(judge + 900, "judge", { type: "progress", message: "Matching passages", fraction: 0.5 });
  handoff(judge + 1850, "judge", "reporter", "Scores ready");
  say(judge + 1900, "judge", {
    type: "result",
    summary: `${String(scored)} pipelines scored`,
    data: { scored },
  });
  say(judge + 2100, "reporter", { type: "agent_started", task: "Rank the pipelines" });
  say(judge + 3200, "reporter", { type: "result", summary: "Ranking ready", data: {} });

  return script
    .sort((a, b) => a.at - b.at)
    .map(({ at, agent, instance, body }, seq) => ({
      at,
      event: {
        runId: DEMO_RUN_ID,
        seq,
        timestamp: new Date(EPOCH + at).toISOString(),
        agent,
        agentInstanceId: instance,
        parentInstanceId: instance === null ? null : "qa_generator",
        ...body,
      },
    }));
}
