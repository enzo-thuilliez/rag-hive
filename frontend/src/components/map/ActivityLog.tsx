import { useState } from "react";
import type { AgentEvent } from "../../api/events";
import type { RunGraph } from "../../api/graph";
import { duration } from "../../lib/duration";
import { agentIdOf, CANCELLED, timeOf } from "../../lib/runState";
import { describe, nameOf } from "./stages";

/** Events shown at most. The rest of a long run only slows the page down. */
const LOG_LENGTH = 80;

/** Consecutive events of one agent. */
interface Group {
  id: string;
  events: AgentEvent[];
}

function grouped(events: readonly AgentEvent[]): Group[] {
  const groups: Group[] = [];
  for (const event of events) {
    const id = agentIdOf(event);
    const last = groups.at(-1);
    if (last?.id === id) last.events.push(event);
    else groups.push({ id, events: [event] });
  }
  return groups;
}

const isFailure = (event: AgentEvent | undefined) =>
  event?.type === "error" && event.message !== CANCELLED;

/** Tools called one after the other make a single line. */
function lines(events: readonly AgentEvent[]): AgentEvent[][] {
  const result: AgentEvent[][] = [];
  for (const event of events) {
    const last = result.at(-1);
    if (event.type === "tool_call" && last?.[0]?.type === "tool_call") last.push(event);
    else result.push([event]);
  }
  return result;
}

function Entry({
  group,
  graph,
  start,
  fresh,
}: {
  group: Group;
  graph: RunGraph;
  start: number | null;
  fresh: boolean;
}) {
  const [arriving] = useState(fresh);
  const [first] = group.events;
  const at = first && timeOf(first);
  const last = group.events.at(-1);
  const mark = isFailure(last) ? "error" : last?.type === "result" ? "result" : "busy";
  return (
    <li className={arriving ? "log-group log-arriving" : "log-group"}>
      <p className="log-head">
        <i className={`log-mark log-mark-${mark}`} />
        <b>{nameOf(group.id, graph)}</b>
        {typeof at === "number" && start !== null && (
          <time title="Time since the start of the run">{duration((at - start) / 1000)}</time>
        )}
      </p>
      {lines(group.events)
        .reverse()
        .map((line) => {
          const [event] = line;
          if (!event) return null;
          return (
            <p
              key={event.seq}
              className={`log-line ${isFailure(event) ? "log-error" : event.type === "error" ? "" : `log-${event.type}`}`}
            >
              {event.type === "tool_call" ? (
                <>
                  Uses{" "}
                  {line.map((call) => (
                    <code key={call.seq}>{describe(call, graph)}</code>
                  ))}
                </>
              ) : (
                <>
                  {isFailure(event) && <b>Failed: </b>}
                  {describe(event, graph)}
                </>
              )}
            </p>
          );
        })}
    </li>
  );
}

interface ActivityLogProps {
  events: readonly AgentEvent[];
  graph: RunGraph;
  /** Start of the run, in epoch milliseconds. */
  start: number | null;
  fresh: boolean;
}

/** What the agents did, latest first, one block per turn of an agent. */
export function ActivityLog({ events, graph, start, fresh }: ActivityLogProps) {
  if (events.length === 0) return <p className="log-empty">Nothing has happened yet.</p>;
  return (
    <ol className="log" tabIndex={0} aria-label="Log, latest first">
      {grouped(events.slice(-LOG_LENGTH))
        .reverse()
        .map((group) => (
          <Entry
            key={group.events[0]?.seq}
            group={group}
            graph={graph}
            start={start}
            fresh={fresh}
          />
        ))}
    </ol>
  );
}
