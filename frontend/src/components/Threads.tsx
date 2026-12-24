import { useState } from "react";
import { useWidth } from "../hooks/useWidth";
import { pipelineLabel, PARTS, type Part } from "../lib/grid";
import { componentMeans, type RankedOutcome } from "../lib/ranking";

interface Point {
  x: number;
  y: number;
}

interface ThreadsProps {
  ranking: readonly RankedOutcome[];
  /** Pipeline picked in the ranking below, drawn on top. */
  selectedId: string | null;
}

/** Percentage without decimals, the way scores are shown everywhere. */
function percent(score: number): string {
  return `${String(Math.round(score * 100))}%`;
}

const SPREAD = 34;

/**
 * Every pipeline as a thread through the components it uses, ending at its score.
 *
 * Runs left to right on wide screens and top to bottom on narrow ones. Stages with a single
 * component are left out, since they don't separate pipelines.
 */
export function Threads({ ranking, selectedId }: ThreadsProps) {
  const [ref, width] = useWidth();
  const [picked, setPicked] = useState<string | null>(null);
  const vertical = width < 640;
  const height = vertical ? 520 : 440;
  const means = componentMeans(ranking);
  const stages = PARTS.filter((stage) => means[stage].length > 1);
  const scored = ranking.filter((entry) => entry.score !== null);
  const scores = scored.map(({ score }) => score ?? 0);
  const low = Math.max(0, Math.floor(Math.min(...scores, 1) * 10 - 0.3) / 10);
  const high = Math.min(1, Math.ceil(Math.max(...scores, 0) * 10 + 0.3) / 10);

  // `along` runs through the stages, `across` spreads the components of one stage.
  const place = (along: number, across: number): Point =>
    vertical
      ? { x: across * width, y: 44 + along * (height - 100) }
      : { x: 80 + along * (width - 150), y: 34 + across * (height - 50) };
  const stageAt = (index: number) => index / Math.max(1, stages.length);
  const nodeAt = (stage: Part, name: string, index: number) => {
    const nodes = means[stage];
    const slot = nodes.findIndex((node) => node.name === name);
    return place(stageAt(index), (slot + 0.5) / nodes.length);
  };
  const scoreAt = (score: number) => {
    const share = (score - low) / (high - low || 1);
    return place(1, vertical ? 0.06 + share * 0.88 : 0.96 - share * 0.92);
  };

  const pathOf = (entry: RankedOutcome, order: number): string => {
    const shift = scored.length > 1 ? (order / (scored.length - 1) - 0.5) * SPREAD : 0;
    const points = stages.map((stage, index) => {
      const node = nodeAt(stage, entry.pipeline[stage], index);
      return vertical ? { x: node.x - shift, y: node.y } : { x: node.x, y: node.y + shift };
    });
    points.push(scoreAt(entry.score ?? 0));
    return points
      .map((point, index) => {
        const from = points[index - 1];
        const at = `${point.x.toFixed(1)} ${point.y.toFixed(1)}`;
        if (!from) return `M${at}`;
        const middle = vertical ? (from.y + point.y) / 2 : (from.x + point.x) / 2;
        return vertical
          ? `C${from.x.toFixed(1)} ${middle.toFixed(1)} ${point.x.toFixed(1)} ${middle.toFixed(1)} ${at}`
          : `C${middle.toFixed(1)} ${from.y.toFixed(1)} ${middle.toFixed(1)} ${point.y.toFixed(1)} ${at}`;
      })
      .join("");
  };

  const dimmed = ({ pipeline }: RankedOutcome) =>
    picked !== null && !PARTS.some((stage) => `${stage}-${pipeline[stage]}` === picked);
  // Paint the best last, so it stays on top.
  const drawn = scored.map((entry, order) => ({ entry, order })).reverse();
  const front = drawn.find(({ entry }) => entry.pipeline.id === selectedId);
  if (front) drawn.push(front);
  const ticks = [low, (low + high) / 2, high];

  return (
    <div ref={ref} className="threads" style={{ height }}>
      {width > 0 && (
        <>
          <svg
            width={width}
            height={height}
            role="img"
            aria-label="Pipelines by component and score"
          >
            {ticks.map((tick) => {
              const { x, y } = scoreAt(tick);
              return (
                <text
                  key={tick}
                  x={vertical ? x : x + 16}
                  y={vertical ? y + 28 : y + 4}
                  textAnchor={vertical ? "middle" : "start"}
                >
                  {percent(tick)}
                </text>
              );
            })}
            {drawn.map(({ entry, order }, index) => {
              const selected = entry === front?.entry;
              const end = scoreAt(entry.score ?? 0);
              return (
                <g
                  key={`${entry.pipeline.id}-${String(index)}`}
                  className={`thread thread-${entry.standing} ${selected ? "thread-selected" : ""} ${dimmed(entry) && !selected ? "thread-dimmed" : ""}`}
                >
                  <title>{`${pipelineLabel(entry.pipeline)}: ${percent(entry.score ?? 0)}`}</title>
                  <path d={pathOf(entry, order)} />
                  <circle cx={end.x} cy={end.y} r={5} />
                </g>
              );
            })}
          </svg>
          {stages.flatMap((stage, index) =>
            means[stage].map(({ name, score }) => {
              const { x, y } = nodeAt(stage, name, index);
              return (
                <button
                  key={`${stage}-${name}`}
                  type="button"
                  className="thread-node"
                  aria-pressed={picked === `${stage}-${name}`}
                  aria-label={`${name}, average score ${percent(score)}`}
                  style={{ left: x, top: y }}
                  onClick={() => {
                    const node = `${stage}-${name}`;
                    setPicked(picked === node ? null : node);
                  }}
                >
                  <span>{name}</span> <b>{percent(score)}</b>
                </button>
              );
            }),
          )}
        </>
      )}
    </div>
  );
}
