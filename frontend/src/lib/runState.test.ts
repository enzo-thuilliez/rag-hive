import { describe, expect, it } from "vitest";
import { scriptDemoRun } from "../demo/demoRun";
import { buildPipelines, fullSelection, pipelineLabel } from "./grid";
import { agentIdOf, foldEvents, isTerminal, pipelineOf, pipelinesFromPlan } from "./runState";

const script = scriptDemoRun(fullSelection()).map(({ event }) => event);

describe("simulated run follows the event contract", () => {
  it("numbers events from 0 without gaps", () => {
    expect(script.map(({ seq }) => seq)).toEqual(script.map((_, index) => index));
  });

  it("brackets each agent between agent_started and one result or error", () => {
    for (const id of new Set(script.map(agentIdOf))) {
      const own = script.filter((event) => agentIdOf(event) === id).map(({ type }) => type);
      expect(own[0]).toBe("agent_started");
      expect(["result", "error"]).toContain(own.at(-1));
      expect(own.filter((type) => type === "result" || type === "error")).toHaveLength(1);
    }
  });

  it("ends on its only terminal event", () => {
    expect(script.filter(isTerminal)).toEqual([script.at(-1)]);
  });
});

describe("foldEvents", () => {
  it("shows planned workers as waiting before they start", () => {
    const planned = script.findIndex(({ agent, type }) => agent === "planner" && type === "result");
    const state = foldEvents(script.slice(0, planned + 1));
    expect(state.workers).toHaveLength(48);
    expect(state.workers.every(({ status }) => status === "waiting")).toBe(true);
  });

  it("keeps going when a worker fails", () => {
    const state = foldEvents(script);
    expect(state.ended).toBe(true);
    expect(state.workers.filter(({ status }) => status === "failed")).toHaveLength(1);
    expect(state.workers.filter(({ status }) => status === "done")).toHaveLength(47);
    expect(state.agents.get("reporter")?.status).toBe("done");
  });

  it("ends when the backend stops while a worker is busy", () => {
    const working = script.findIndex(({ agentInstanceId }) => agentInstanceId === "worker-1");
    const last = script[working];
    if (!last) throw new Error("the demo has no worker");
    const cut = { ...last, type: "error", message: "stopped", recoverable: false } as const;
    const state = foldEvents([...script.slice(0, working + 1), { ...cut, seq: last.seq + 1 }]);
    expect(state.ended).toBe(true);
    expect(state.workers).toHaveLength(48);
    expect(state.fatal?.detail).toBe("stopped");
  });

  it("maps worker-n to the n-th planned pipeline", () => {
    expect(pipelineOf(foldEvents(script), "worker-3")).toEqual(buildPipelines(fullSelection())[2]);
  });

  it("accepts pipelines without an embedder", () => {
    const config = { id: "cfg-1", parser: "pypdf", chunker: "fixed", retriever: "bm25" };
    const [pipeline] = pipelinesFromPlan({ configs: [{ ...config, embedder: null }] });
    expect(pipeline?.embedder).toBe("none");
    expect(pipeline && pipelineLabel(pipeline)).toBe("pypdf → fixed → bm25");
  });

  it("ignores malformed plans", () => {
    expect(pipelinesFromPlan({ configs: [null, "x", { id: "cfg-1" }] })).toEqual([]);
    expect(pipelinesFromPlan({})).toEqual([]);
  });
});
