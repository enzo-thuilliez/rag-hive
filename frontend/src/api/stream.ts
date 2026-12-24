/** Subscription to a run's server-sent events (`GET /api/runs/{runId}/events`). */
import { config } from "../config";
import { isTerminal } from "../lib/runState";
import { API_PREFIX } from "./client";
import { AGENT_EVENT_TYPES, AGENT_NAMES, type AgentEvent } from "./events";

/**
 * State of the connection. `empty`: the backend closed the stream without sending anything.
 * `offline`: it refused the stream or can't be reached; the browser doesn't say which.
 */
export type StreamStatus = "connecting" | "live" | "reconnecting" | "ended" | "empty" | "offline";

const TYPE_NAMES: readonly string[] = AGENT_EVENT_TYPES;
const ROLE_NAMES: readonly string[] = AGENT_NAMES;

/** Parse one SSE `data` payload. Returns null when it is not an agent event. */
export function parseAgentEvent(data: string): AgentEvent | null {
  let body: unknown;
  try {
    body = JSON.parse(data);
  } catch {
    return null;
  }
  if (typeof body !== "object" || body === null) return null;
  const event = body as Record<string, unknown>;
  const valid =
    typeof event.seq === "number" &&
    typeof event.type === "string" &&
    TYPE_NAMES.includes(event.type) &&
    typeof event.agent === "string" &&
    ROLE_NAMES.includes(event.agent);
  return valid ? (body as AgentEvent) : null;
}

/** The part of `EventSource` used here, so tests can pass a fake. */
export type EventSourceFactory = (url: string) => EventSource;

/**
 * Follow a run until its last event. The browser reconnects by itself with `Last-Event-ID`;
 * replayed events are dropped by `seq`.
 * Returns a function that closes the connection.
 */
export function followRun(
  runId: string,
  onEvent: (event: AgentEvent) => void,
  onStatus: (status: StreamStatus) => void,
  open: EventSourceFactory = (url) => new EventSource(url),
): () => void {
  const source = open(`${config.apiBaseUrl}${API_PREFIX}/runs/${encodeURIComponent(runId)}/events`);
  let lastSeq = -1;
  let opened = false;

  const receive = (message: MessageEvent<string>) => {
    const event = parseAgentEvent(message.data);
    if (!event || event.seq <= lastSeq) return;
    lastSeq = event.seq;
    onEvent(event);
    if (isTerminal(event)) {
      source.close();
      onStatus("ended");
    }
  };

  source.addEventListener("open", () => {
    opened = true;
    onStatus("live");
  });
  for (const type of AGENT_EVENT_TYPES) {
    if (type !== "error") source.addEventListener(type, receive);
  }
  // The name `error` is shared: a MessageEvent is an agent's failure, a plain Event is the
  // connection dropping.
  source.addEventListener("error", (event: Event) => {
    if (event instanceof MessageEvent) {
      receive(event as MessageEvent<string>);
    } else if (opened && lastSeq < 0) {
      source.close();
      onStatus("empty");
    } else if (source.readyState === 2 || !opened) {
      source.close();
      onStatus("offline");
    } else {
      onStatus("reconnecting");
    }
  });
  return () => {
    source.close();
  };
}
