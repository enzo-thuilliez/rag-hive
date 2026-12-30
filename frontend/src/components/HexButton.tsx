import { memo, useState } from "react";
import type { AgentName } from "../api/events";
import type { AgentStatus } from "../lib/runState";
import { Bee } from "./Bee";
import { AgentIcon } from "./map/AgentIcon";

interface HexButtonProps {
  id: string;
  /** Full description for assistive tech and the tooltip. */
  label: string;
  status: AgentStatus;
  /** Honey level between 0 and 1. */
  progress: number;
  selected: boolean;
  /** Called with `id`. Keep it stable: a comb holds many cells. */
  onSelect: (id: string) => void;
  /** Text shown in the cell. */
  title: string;
  note?: string | undefined;
  /** Draws what this agent does above its name. */
  icon?: AgentName;
  x: number;
  y: number;
  width: number;
  height: number;
  /** True when the run is being watched, so what appears now may make an entrance. */
  fresh: boolean;
  /** Turn in which the cell is built, when several come at once. */
  turn?: number;
}

/** The bee at work on a cell. It lands once the flight that brings it is over. */
function Worker({ fresh }: { fresh: boolean }) {
  const [landing] = useState(fresh);
  return (
    <span className={landing ? "hex-bee hex-bee-landing" : "hex-bee"}>
      <Bee />
    </span>
  );
}

/**
 * A wax cell. It fills with honey as its agent works, gets a wax lid when the work is done, and
 * breaks when it fails.
 */
export const HexButton = memo(function HexButton(props: HexButtonProps) {
  const { id, label, status, progress, selected, onSelect, title, note, icon, fresh } = props;
  const { x, y, width, height, turn } = props;
  const [building] = useState(fresh && turn !== undefined);
  const level = `${String((1 - progress) * 100)}%`;
  const text = (
    <span className="hex-text" aria-hidden="true">
      {icon && <AgentIcon agent={icon} />}
      <strong>{title}</strong>
      {note !== undefined && <small>{note}</small>}
    </span>
  );
  return (
    <button
      type="button"
      className={`hex hex-${status} ${building ? "hex-building" : ""}`}
      style={{
        left: x,
        top: y,
        width,
        height,
        animationDelay: building ? `${String((turn ?? 0) * 14)}ms` : undefined,
      }}
      aria-label={label}
      aria-pressed={selected}
      title={label}
      onClick={() => {
        onSelect(id);
      }}
    >
      <span className="hex-rim" />
      <span className="hex-body">
        {status !== "failed" && text}
        {status !== "waiting" && status !== "failed" && (
          <span className="hex-level" style={{ transform: `translateY(${level})` }}>
            {status === "working" && (
              <svg className="hex-crest" viewBox="0 0 80 10" preserveAspectRatio="none">
                <path d="M0 6q5-7 10 0t10 0 10 0 10 0 10 0 10 0 10 0 10 0v4H0Z" />
              </svg>
            )}
            <span className="hex-honey">
              {/* The same words in dark ink, held in place, so they show only under the honey. */}
              <span style={{ transform: `translateY(-${level})` }}>{text}</span>
            </span>
          </span>
        )}
        {(status === "working" || status === "done") && <span className="hex-lid">{text}</span>}
        {status === "failed" && (
          <>
            <span className="hex-shard" />
            <span className="hex-shard">{text}</span>
          </>
        )}
      </span>
      {status === "working" && <Worker fresh={fresh} />}
    </button>
  );
});
