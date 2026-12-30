import { useState, type CSSProperties } from "react";
import { useSeen } from "../hooks/useSeen";
import { useWidth } from "../hooks/useWidth";
import { pipelineLabel, PARTS, type Part } from "../lib/grid";
import { componentMeans, partGaps, percent, type RankedOutcome } from "../lib/ranking";
import { Bee } from "./Bee";

interface Point {
  x: number;
  y: number;
}

interface ThreadsProps {
  ranking: readonly RankedOutcome[];
  /** Pipeline picked here or in the ranking, drawn on top. */
  selectedId: string | null;
  onSelect: (id: string | null) => void;
}

const SPREAD = 34;
const STANDING = {
  leader: "the leader",
  tied: "tied with the leader",
  behind: "behind the leader",
  failed: "failed",
} as const;

const at = ({ x, y }: Point) => `${x.toFixed(1)} ${y.toFixed(1)}`;

/** Path data a stylesheet can read, so a thread slides to its new course instead of jumping. */
const course = (path: string, order = 0) =>
  ({ "--course": `path("${path}")`, "--i": order }) as CSSProperties;

/** End of a thread: a cell for the pipelines in the lead, a dot for the others. */
function End({ standing }: { standing: RankedOutcome["standing"] }) {
  return standing === "behind" ? <circle r={4} /> : <path d="M0-8 7-4V4L0 8-7 4V-4Z" />;
}

/**
 * Every pipeline as a thread through the components it uses, ending at its score.
 *
 * Runs left to right on wide screens and top to bottom on narrow ones. Stages with a single
 * component are left out, since they don't separate pipelines.
 */
export function Threads({ ranking, selectedId, onSelect }: ThreadsProps) {
  const [ref, width] = useWidth();
  const [seenRef, seen] = useSeen();
  const [picked, setPicked] = useState<string | null>(null);
  const [hovered, setHovered] = useState<string | null>(null);
  const means = componentMeans(ranking);
  const stages = PARTS.filter((stage) => means[stage].length > 1);
  const most = Math.max(...stages.map((stage) => means[stage].length), 0);
  const vertical = width < 640;
  const height = vertical ? 110 + stages.length * 140 : Math.max(430, 60 + most * 74);
  const scored = ranking.filter((entry) => entry.score !== null);
  const scores = scored.map(({ score }) => score ?? 0);
  const low = Math.max(0, Math.floor(Math.min(...scores, 1) * 10 - 0.3) / 10);
  const high = Math.min(1, Math.ceil(Math.max(...scores, 0) * 10 + 0.3) / 10);

  // `along` runs through the stages, `across` spreads the components of one stage.
  const place = (along: number, across: number): Point =>
    vertical
      ? { x: across * width, y: 56 + along * (height - 110) }
      : { x: 78 + along * (width - 160), y: 40 + across * (height - 56) };
  const stageAt = (index: number) => index / Math.max(1, stages.length);
  const nodeAt = (stage: Part, name: string, index: number): Point => {
    const nodes = means[stage];
    const slot = nodes.findIndex((node) => node.name === name);
    const point = place(stageAt(index), (slot + 0.5) / nodes.length);
    // Too many to sit side by side on a phone: every other one steps down.
    return vertical && nodes.length > 4 ? { ...point, y: point.y + (slot % 2) * 46 } : point;
  };
  const scoreAt = (score: number): Point => {
    const share = (score - low) / (high - low || 1);
    return place(1, vertical ? 0.06 + share * 0.88 : 0.96 - share * 0.92);
  };

  const pathOf = (entry: RankedOutcome): string => {
    const order = scored.indexOf(entry);
    const shift = scored.length > 1 ? (order / (scored.length - 1) - 0.5) * SPREAD : 0;
    const points = stages.map((stage, index) => {
      const node = nodeAt(stage, entry.pipeline[stage], index);
      return vertical ? { x: node.x - shift, y: node.y } : { x: node.x, y: node.y + shift };
    });
    points.push(scoreAt(entry.score ?? 0));
    return points
      .map((point, index) => {
        const from = points[index - 1];
        if (!from) return `M${at(point)}`;
        const middle = vertical ? (from.y + point.y) / 2 : (from.x + point.x) / 2;
        const [a, b] = vertical
          ? [
              { x: from.x, y: middle },
              { x: point.x, y: middle },
            ]
          : [
              { x: middle, y: from.y },
              { x: middle, y: point.y },
            ];
        return `C${at(a)} ${at(b)} ${at(point)}`;
      })
      .join("");
  };

  const follows = ({ pipeline }: RankedOutcome) =>
    picked === null || PARTS.some((stage) => `${stage}-${pipeline[stage]}` === picked);
  // Drawn in an order that never changes, so a new ranking moves threads and redraws none.
  const drawn = [...scored].sort((a, b) => (a.pipeline.id < b.pipeline.id ? -1 : 1));
  const leader = scored[0];
  const shown = scored.find(({ pipeline }) => pipeline.id === (hovered ?? selectedId));
  const pickedNode = stages
    .flatMap((stage) => means[stage].map((node) => ({ ...node, id: `${stage}-${node.name}` })))
    .find(({ id }) => id === picked);

  const thread = (entry: RankedOutcome, name: string, className: string) => {
    const { pipeline, standing, score } = entry;
    const end = scoreAt(score ?? 0);
    const path = pathOf(entry);
    return (
      <g
        key={name}
        className={`thread thread-${standing} ${className}`}
        style={course(path, scored.indexOf(entry))}
        onPointerEnter={() => {
          setHovered(pipeline.id);
        }}
        onPointerLeave={() => {
          setHovered(null);
        }}
        onClick={() => {
          onSelect(selectedId === pipeline.id ? null : pipeline.id);
        }}
      >
        <path className="thread-reach" d={path} />
        <path className="thread-line" d={path} pathLength={1} />
        <g
          className="thread-end"
          style={{ transform: `translate(${String(end.x)}px, ${String(end.y)}px)` }}
        >
          <End standing={standing} />
        </g>
      </g>
    );
  };

  return (
    <section className="threads-section" ref={seenRef}>
      <div className="threads-text">
        <h2>Follow the threads</h2>
        <p>
          Each thread is a pipeline: it runs through its components and ends at its score. The
          percentage on a component is the average of every pipeline using it.
        </p>
        <ul className="threads-legend" aria-label="Threads">
          {(["leader", "tied", "behind"] as const)
            .filter((standing) => scored.some((entry) => entry.standing === standing))
            .map((standing) => (
              <li key={standing}>
                <svg viewBox="0 0 46 20" aria-hidden="true">
                  <g className={`thread thread-${standing}`}>
                    <path className="thread-line" d="M0 10H36" />
                    <g className="thread-end" transform="translate(36 10)">
                      <End standing={standing} />
                    </g>
                  </g>
                </svg>
                {STANDING[standing]}
              </li>
            ))}
        </ul>
      </div>
      <div className="threads-gaps">
        <h3>What made the difference</h3>
        <ul>
          {partGaps(means).map(({ part, best, worst }) => (
            <li key={part}>
              <b>{part}</b>
              <span>
                {best.name} averages {percent(best.score)}, {worst.name} {percent(worst.score)}
              </span>
              <i
                aria-hidden="true"
                style={{
                  left: percent(worst.score),
                  width: percent(best.score - worst.score),
                }}
              />
            </li>
          ))}
        </ul>
        <p>Averages from this run only: a wide gap is a hint, not a proof.</p>
      </div>
      <div className="threads-chart">
        <p className="threads-reading" role="status">
          {shown ? (
            <>
              <b>{pipelineLabel(shown.pipeline)}</b> scores {percent(shown.score ?? 0)},{" "}
              {STANDING[shown.standing]}.
            </>
          ) : pickedNode ? (
            <>
              <b>{pickedNode.name}</b> is in {scored.filter(follows).length} pipelines:{" "}
              {percent(pickedNode.score)} on average, {percent(scored.find(follows)?.score ?? 0)} at
              best.
            </>
          ) : (
            "Pick a component or a thread to follow it."
          )}
        </p>
        <div ref={ref} className={seen ? "threads threads-seen" : "threads"} style={{ height }}>
          {width > 0 && (
            <>
              <svg
                width={width}
                height={height}
                role="img"
                aria-label="Pipelines by component and score"
              >
                {!vertical &&
                  stages.map((stage, index) => (
                    <text key={stage} x={place(stageAt(index), 0).x} y={16} textAnchor="middle">
                      {stage}
                    </text>
                  ))}
                {[low, (low + high) / 2, high].map((tick) => {
                  const { x, y } = scoreAt(tick);
                  return (
                    <text
                      key={tick}
                      x={vertical ? x : x + 20}
                      y={vertical ? y + 32 : y + 4}
                      textAnchor={vertical ? "middle" : "start"}
                    >
                      {percent(tick)}
                    </text>
                  );
                })}
                {drawn.map((entry) =>
                  thread(entry, entry.pipeline.id, follows(entry) ? "" : "thread-dimmed"),
                )}
                {leader && thread(leader, "top", follows(leader) ? "" : "thread-dimmed")}
                {shown && thread(shown, "shown", "thread-shown")}
              </svg>
              {leader && (
                <span className="threads-bee" style={course(pathOf(leader))} aria-hidden="true">
                  <Bee />
                </span>
              )}
              {stages.flatMap((stage, index) =>
                means[stage].map(({ name, score }) => {
                  const { x, y } = nodeAt(stage, name, index);
                  const id = `${stage}-${name}`;
                  const used = shown?.pipeline[stage] === name;
                  return (
                    <button
                      key={id}
                      type="button"
                      className={used ? "thread-node thread-node-used" : "thread-node"}
                      aria-pressed={picked === id}
                      aria-label={`${stage} ${name}, average score ${percent(score)}`}
                      style={{
                        transform: `translate(${String(x)}px, ${String(y)}px) translate(-50%, -50%)`,
                      }}
                      onClick={() => {
                        setPicked(picked === id ? null : id);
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
      </div>
    </section>
  );
}
