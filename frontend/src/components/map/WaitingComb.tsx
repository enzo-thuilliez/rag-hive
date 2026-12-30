import type { AgentStatus } from "../../lib/runState";
import { Bee } from "../Bee";

const PARTS = [
  ["Read", "Get the text out of the PDF"],
  ["Cut", "Split it into passages"],
  ["Index", "Make them quick to search"],
  ["Search", "Find those that answer"],
] as const;

interface WaitingCombProps {
  /** Where the Planner stands. */
  planner: AgentStatus;
  /** The run ended before there was a comb. */
  over: boolean;
}

/** Stands where the comb will be. Uses the wait to say what a pipeline is. */
export function WaitingComb({ planner, over }: WaitingCombProps) {
  if (over)
    return (
      <p className="waiting-comb waiting-over">The run ended before any pipeline was chosen.</p>
    );
  return (
    <div className="waiting-comb">
      <div className="waggle-floor" aria-hidden="true">
        <svg viewBox="0 0 200 120">
          <path d="M100 96V24C100 4 184 0 184 60S100 116 100 96V24C100 4 16 0 16 60s84 56 84 36Z" />
        </svg>
        <span className="waggle-bee">
          <Bee />
        </span>
      </div>
      <p>
        {planner === "working"
          ? "The Planner is choosing the pipelines. Each one gets a cell here."
          : "Once the document is measured, the Planner chooses the pipelines to try. Each one gets a cell here."}
      </p>
      <h2>What every pipeline does</h2>
      <ol>
        {PARTS.map(([name, what]) => (
          <li key={name}>
            <b>{name}</b>
            <span>{what}</span>
          </li>
        ))}
      </ol>
    </div>
  );
}
