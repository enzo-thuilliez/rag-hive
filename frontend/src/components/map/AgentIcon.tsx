import type { AgentName } from "../../api/events";

const PATHS: Record<AgentName, string> = {
  // A page under a lens.
  profiler:
    "M14 20H5V3h12v6M8.5 7.5h5M8.5 11h2.5M20.5 20.5l-2.6-2.6M19 15a3.5 3.5 0 1 1-7 0 3.5 3.5 0 0 1 7 0Z",
  // One way in, several ways out.
  planner: "M3 12h5M8 12l5-7h7M8 12h12M8 12l5 7h7M18 3l2 2-2 2M18 10l2 2-2 2M18 17l2 2-2 2",
  qa_generator: "M8 8.5C8 5.5 9.8 4 12 4s4 1.5 4 4c0 3-4 3.2-4 6.5M12 19.5v.5",
  // Three cells.
  worker:
    "m12 3 3.5 2v4L12 11 8.5 9V5ZM8.5 12l3.5 2v4l-3.5 2L5 18v-4ZM15.5 12l3.5 2v4l-3.5 2-3.5-2",
  // Scales.
  judge: "M12 4v16M8 20h8M5 7h14M5 7l-2.5 6h5ZM19 7l-2.5 6h5Z",
  // A podium.
  reporter: "M3 20v-6h6v6M9 20V8h6v12M15 20v-8h6v8M2 20h20M12 3v1.5",
};

/** A small line drawing of what an agent does. */
export function AgentIcon({ agent }: { agent: AgentName }) {
  return (
    <svg className="agent-icon" viewBox="0 0 24 24" aria-hidden="true">
      <path d={PATHS[agent]} />
    </svg>
  );
}
