import { describe, expect, it } from "vitest";
import type { AgentEvent } from "./events";
import { followRun, parseAgentEvent, type StreamStatus } from "./stream";

class FakeSource extends EventTarget {
  readyState = 0;
  close() {
    this.readyState = 2;
  }
  send(type: string, body: object) {
    this.dispatchEvent(new MessageEvent(type, { data: JSON.stringify({ type, ...body }) }));
  }
}

function follow() {
  const source = new FakeSource();
  const events: AgentEvent[] = [];
  const statuses: StreamStatus[] = [];
  let url = "";
  followRun(
    "run 1",
    (event) => events.push(event),
    (status) => statuses.push(status),
    (target) => {
      url = target;
      return source as unknown as EventSource;
    },
  );
  return { source, events, statuses, url };
}

describe("followRun", () => {
  it("collects events, drops replays and stops at the Reporter's result", () => {
    const { source, events, statuses, url } = follow();
    source.dispatchEvent(new Event("open"));
    source.send("agent_started", { seq: 0, agent: "reporter", task: "Rank" });
    source.dispatchEvent(new Event("error"));
    source.send("agent_started", { seq: 0, agent: "reporter", task: "Rank" });
    source.send("result", { seq: 1, agent: "reporter", summary: "Done", data: {} });
    expect(url).toBe("/api/runs/run%201/events");
    expect(events.map(({ seq }) => seq)).toEqual([0, 1]);
    expect(statuses).toEqual(["live", "reconnecting", "ended"]);
    expect(source.readyState).toBe(2);
  });

  it("tells an agent's error event from a dropped connection", () => {
    const { source, events, statuses } = follow();
    source.dispatchEvent(new Event("open"));
    source.send("error", { seq: 0, agent: "worker", message: "boom", recoverable: false });
    expect(events).toHaveLength(1);
    expect(statuses).toEqual(["live"]);
  });

  it("stops retrying a stream that closes without events", () => {
    const { source, statuses } = follow();
    source.dispatchEvent(new Event("open"));
    source.dispatchEvent(new Event("error"));
    expect(statuses).toEqual(["live", "empty"]);
    expect(source.readyState).toBe(2);
  });

  it("reports an unreachable backend", () => {
    const { source, statuses } = follow();
    source.dispatchEvent(new Event("error"));
    expect(statuses).toEqual(["offline"]);
  });
});

describe("parseAgentEvent", () => {
  it("rejects anything that is not an agent event", () => {
    expect(parseAgentEvent("not json")).toBeNull();
    expect(parseAgentEvent('{"seq":1,"type":"nope","agent":"judge"}')).toBeNull();
  });
});
