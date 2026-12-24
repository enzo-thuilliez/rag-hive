// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { DEMO_GRAPH } from "../demo/demoRun";
import { AgentMapPage } from "./AgentMapPage";

class FakeSource extends EventTarget {
  static last: FakeSource;
  readyState = 0;
  seq = 0;
  constructor(readonly url: string) {
    super();
    FakeSource.last = this;
  }
  close() {
    this.readyState = 2;
  }
  send(type: string, agent: string, body: object) {
    const data = JSON.stringify({ type, agent, seq: this.seq++, agentInstanceId: null, ...body });
    act(() => {
      this.dispatchEvent(new MessageEvent(type, { data }));
    });
  }
  open() {
    act(() => {
      this.dispatchEvent(new Event("open"));
    });
  }
  drop() {
    act(() => {
      this.dispatchEvent(new Event("error"));
    });
  }
}

let healthy = true;
let calls: string[] = [];

beforeEach(() => {
  healthy = true;
  vi.stubGlobal("EventSource", FakeSource);
  vi.stubGlobal(
    "ResizeObserver",
    class {
      observe() {
        return undefined;
      }
      disconnect() {
        return undefined;
      }
    },
  );
  calls = [];
  vi.stubGlobal("fetch", (url: string, init: RequestInit = {}) => {
    calls.push(`${init.method ?? "GET"} ${url}`);
    if (url.endsWith("/cancel")) return Promise.resolve(new Response(null, { status: 204 }));
    if (url.endsWith("/graph")) return Promise.resolve(Response.json(DEMO_GRAPH));
    if (healthy) return Promise.resolve(Response.json({ status: "ok", version: "1" }));
    return Promise.reject(new TypeError("fetch failed"));
  });
  render(
    <MemoryRouter initialEntries={["/runs/r1/map"]}>
      <Routes>
        <Route path="runs/:runId/map" element={<AgentMapPage />} />
      </Routes>
    </MemoryRouter>,
  );
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const PLAN = {
  configs: [
    { id: "cfg-1", parser: "pypdf", chunker: "fixed", embedder: null, retriever: "bm25" },
    { id: "cfg-2", parser: "pypdf", chunker: "fixed", embedder: "bge", retriever: "dense" },
  ],
};

it("follows a run from its plan to its last event", async () => {
  const source = FakeSource.last;
  expect(source.url).toBe("/api/runs/r1/events");
  await screen.findByRole("button", { name: /^Planner: Waiting/ });

  source.send("agent_started", "planner", { task: "Pick" });
  expect(screen.getByRole("button", { name: /^Planner: Working/ })).toBeTruthy();
  source.send("result", "planner", { summary: "2 pipelines", data: PLAN });
  expect(screen.getByRole("heading", { level: 1 }).textContent).toBe("0 of 2 pipelines done");

  source.send("result", "worker", { agentInstanceId: "worker-1", summary: "ok", data: {} });
  source.send("error", "worker", {
    agentInstanceId: "worker-2",
    message: "no model",
    recoverable: true,
  });
  expect(screen.getByRole("heading", { level: 1 }).textContent).toBe(
    "1 of 2 pipelines done, 1 failed",
  );

  source.send("result", "reporter", { summary: "Best: 1", data: {} });
  expect(screen.getByRole("status").textContent).toContain("Run over");
  expect(screen.getByRole("link", { name: "See results" }).getAttribute("href")).toBe(
    "/runs/r1/results",
  );
  expect(source.readyState).toBe(2);
});

it("shows the progress of a working agent", () => {
  const source = FakeSource.last;
  source.send("agent_started", "profiler", { task: "Read" });
  source.send("progress", "profiler", { message: "Looking for tables", fraction: 0.6 });

  fireEvent.click(screen.getByRole("button", { name: /^Profiler: Working. Looking for tables/ }));

  expect(screen.getByRole<HTMLProgressElement>("progressbar").value).toBe(0.6);
  source.send("result", "profiler", { summary: "3 pages", data: {} });
  expect(screen.queryByRole("progressbar")).toBeNull();
});

it("groups failed workers by reason and leads to each one", () => {
  const source = FakeSource.last;
  source.send("result", "planner", { summary: "2 pipelines", data: PLAN });
  for (const agentInstanceId of ["worker-1", "worker-2"])
    source.send("error", "worker", { agentInstanceId, message: "no space", recoverable: true });

  expect(screen.getByRole("region", { name: "Failures" }).textContent).toContain(
    "2 failed: no space",
  );
  fireEvent.click(screen.getByText("pypdf → fixed → bm25"));
  expect(screen.getByRole("heading", { name: "worker-1" })).toBeTruthy();
  expect(screen.getByText("Failed. no space")).toBeTruthy();
});

it("says which agent stopped the run, and why", () => {
  const source = FakeSource.last;
  source.send("error", "planner", { message: "Ollama is not running", recoverable: false });

  expect(screen.getByRole("heading", { level: 1 }).textContent).toBe("The run stopped");
  expect(screen.getByRole("alert").textContent).toBe("Planner: Ollama is not running");
  expect(screen.queryByRole("link", { name: "See results" })).toBeNull();
});

it("cancels a run after asking once more", () => {
  const source = FakeSource.last;
  source.open();

  fireEvent.click(screen.getByRole("button", { name: "Cancel the run" }));
  fireEvent.click(screen.getByRole("button", { name: "Keep going" }));
  expect(calls).not.toContain("POST /api/runs/r1/cancel");
  fireEvent.click(screen.getByRole("button", { name: "Cancel the run" }));
  fireEvent.click(screen.getByRole("button", { name: "Stop and lose the results" }));
  expect(calls).toContain("POST /api/runs/r1/cancel");

  source.send("error", "planner", { message: "cancelled", recoverable: false });
  expect(screen.queryByRole("button", { name: /Cancel/ })).toBeNull();
});

it("says when the connection drops and comes back", () => {
  const source = FakeSource.last;
  source.open();
  source.send("agent_started", "profiler", { task: "Read" });
  source.drop();
  expect(screen.getByRole("status").textContent).toBe("Connection lost, reconnecting");
  source.open();
  expect(screen.getByRole("status").textContent).toBe("Live");
});

it("tells an unknown run from a backend that is down", async () => {
  FakeSource.last.drop();
  await screen.findByText(/doesn't know this run/);
});

it("says how to start a backend that is down", async () => {
  healthy = false;
  FakeSource.last.drop();
  await screen.findByText(/make dev/);
});
