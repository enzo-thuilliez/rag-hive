import { useState, type CSSProperties, type ReactNode } from "react";
import { useWidth } from "../../hooks/useWidth";
import { PARTS, pipelineKey, pipelineLabel, type Pipeline } from "../../lib/grid";
import { hexLayout } from "../../lib/hexLayout";

/** Longest time the honey takes to reach the last cell, in milliseconds. */
const SPREAD_MS = 320;

interface PipelineCombProps {
  /** Every pipeline the components could make: one cell each, that never moves. */
  possible: readonly Pipeline[];
  /** Those switched on: their cells hold honey. */
  pipelines: readonly Pipeline[];
  /** Component pointed at in the hive: only its cells stay bright. */
  focus: string | null;
  text: string;
  children?: ReactNode;
}

/** One cell per pipeline, under the hive. They fill and drain as its frames are switched. */
export function PipelineComb({ possible, pipelines, focus, text, children }: PipelineCombProps) {
  const [ref, width] = useWidth();
  const [hovered, setHovered] = useState<Pipeline | null>(null);
  const target = width < 600 ? 40 : possible.length > 60 ? 56 : 74;
  const layout = hexLayout(possible.length, width, target, 4);
  const on = new Set(pipelines.map(pipelineKey));
  const off = possible.length - pipelines.length;
  return (
    <section className="grid-comb" aria-label="Pipelines">
      <div className="grid-comb-head">
        <p role="status">{text}</p>
        {children}
      </div>
      <div
        className="grid-comb-cells"
        ref={ref}
        aria-hidden="true"
        style={{ height: layout.height }}
        onPointerLeave={() => {
          setHovered(null);
        }}
      >
        {layout.cells.map((cell, index) => {
          const pipeline = possible[index];
          if (!pipeline) return null;
          const key = pipelineKey(pipeline);
          const dim = focus !== null && !PARTS.some((part) => pipeline[part] === focus);
          return (
            <span
              key={key}
              className={`wax ${on.has(key) ? "wax-on" : ""} ${dim ? "wax-dim" : ""}`}
              style={
                {
                  left: cell.x,
                  top: cell.y,
                  width: layout.cellWidth,
                  height: layout.cellHeight,
                  "--wait": `${String(Math.round((index / possible.length) * SPREAD_MS))}ms`,
                } as CSSProperties
              }
              onPointerEnter={() => {
                setHovered(pipeline);
              }}
            />
          );
        })}
      </div>
      <p className="grid-comb-key" aria-hidden="true">
        {hovered
          ? `${pipelineLabel(hovered)}${on.has(pipelineKey(hovered)) ? "" : " (switched off)"}`
          : off > 0
            ? `One cell is one pipeline. ${String(off)} of ${String(possible.length)} are switched off.`
            : "One cell is one pipeline. Point at one to see what it is made of."}
      </p>
    </section>
  );
}
