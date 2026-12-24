import type { CSSProperties } from "react";
import type { AgentStatus } from "../lib/runState";

interface HexButtonProps {
  /** Full description for assistive tech and the tooltip. */
  label: string;
  status: AgentStatus;
  /** Honey level between 0 and 1. */
  progress: number;
  selected: boolean;
  onSelect: () => void;
  /** Text shown in the cell. */
  title: string;
  note?: string;
  style?: CSSProperties;
  className?: string;
}

/** A wax cell that fills with honey as its agent works. */
export function HexButton(props: HexButtonProps) {
  const { label, status, progress, selected, onSelect, title, note, style, className } = props;
  return (
    <button
      type="button"
      className={`hex hex-${status} ${className ?? ""}`}
      style={style}
      aria-label={label}
      aria-pressed={selected}
      title={label}
      onClick={onSelect}
    >
      <span className="hex-honey" style={{ transform: `scaleY(${String(progress)})` }} />
      <span className="hex-text">
        <strong>{title}</strong>
        {note !== undefined && <small>{note}</small>}
      </span>
    </button>
  );
}
