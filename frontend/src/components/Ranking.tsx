import { useState } from "react";
import { pipelineLabel } from "../lib/grid";
import type { RankedOutcome } from "../lib/ranking";

const FIRST_ROWS = 12;

const ORDERS = {
  score: "Best score",
  index: "Fastest to index",
  query: "Fastest to query",
} as const;

type Order = keyof typeof ORDERS;

const ORDER_KEYS = Object.keys(ORDERS) as readonly Order[];

function inOrder(ranking: readonly RankedOutcome[], order: Order): readonly RankedOutcome[] {
  if (order === "score") return ranking;
  const cost = ({ error, indexSeconds, queryMs }: RankedOutcome) =>
    error !== null ? Infinity : order === "index" ? indexSeconds : queryMs;
  return [...ranking].sort((a, b) => cost(a) - cost(b));
}

/** One decimal under 10, none above: 0.4, 7.2, 58. */
function amount(value: number): string {
  return value.toLocaleString("en", { maximumFractionDigits: value < 10 ? 1 : 0 });
}

const TICK = 10;

interface MissMapProps {
  values: readonly number[];
  /** Whether each question counts under the current filter. */
  counted: readonly boolean[];
  hovered: number | null;
  onHover: (question: number | null) => void;
}

/** One tick per question: tall for a full score, short for a partial one, flat when missed. */
function MissMap({ values, counted, hovered, onHover }: MissMapProps) {
  return (
    <svg
      className="misses"
      viewBox={`0 0 ${String(values.length * TICK)} 24`}
      preserveAspectRatio="none"
      aria-hidden="true"
      onPointerMove={(event) => {
        const box = event.currentTarget.getBoundingClientRect();
        const share = (event.clientX - box.left) / box.width;
        onHover(Math.min(values.length - 1, Math.max(0, Math.floor(share * values.length))));
      }}
      onPointerLeave={() => {
        onHover(null);
      }}
    >
      {hovered !== null && (
        <rect className="misses-hover" x={hovered * TICK} width={TICK} height={24} />
      )}
      {values.map((value, index) => {
        const level = value === 1 ? "first" : value > 0 ? "found" : "missed";
        const height = { first: 22, found: 13, missed: 3 }[level];
        return (
          <rect
            key={index}
            className={`miss-${level}`}
            opacity={counted[index] === true ? 1 : 0.15}
            x={index * TICK + 1.5}
            y={23 - height}
            width={TICK - 3}
            height={height}
          />
        );
      })}
    </svg>
  );
}

const STANDING_TEXT = { leader: "Leader", tied: "Tied", behind: "", failed: "Failed" } as const;

/** A question as named in the ranking. */
export interface RankingQuestion {
  id: string;
  /** The question itself, when there is one to show. */
  text?: string;
}

interface RankingProps {
  ranking: readonly RankedOutcome[];
  questions: readonly RankingQuestion[];
  counted: readonly boolean[];
  selectedId: string | null;
  onSelect: (id: string | null) => void;
}

/** Every pipeline with its score, the questions it missed and what it costs to run. */
export function Ranking({ ranking, questions, counted, selectedId, onSelect }: RankingProps) {
  const [order, setOrder] = useState<Order>("score");
  const [expanded, setExpanded] = useState(false);
  const [hovered, setHovered] = useState<number | null>(null);
  const ordered = inOrder(ranking, order);
  const rows = expanded ? ordered : ordered.slice(0, FIRST_ROWS);

  const question = hovered === null ? undefined : questions[hovered];
  const running = ranking.filter(({ error }) => error === null);
  const missedBy = running.filter(({ values }) => !values[hovered ?? 0]).length;

  return (
    <section className="ranking">
      <div className="ranking-head">
        <h2>Who missed what</h2>
        <label>
          Order by{" "}
          <select
            value={order}
            onChange={(event) => {
              const next = ORDER_KEYS.find((candidate) => candidate === event.target.value);
              if (next) setOrder(next);
            }}
          >
            {ORDER_KEYS.map((candidate) => (
              <option key={candidate} value={candidate}>
                {ORDERS[candidate]}
              </option>
            ))}
          </select>
        </label>
      </div>
      <p className="ranking-legend">
        {question ? (
          <>
            {question.text ?? `Question ${question.id}`} Missed by {missedBy} of {running.length}{" "}
            pipelines.
          </>
        ) : (
          <>
            One tick per question: <i className="miss-key miss-first" /> full score{" "}
            <i className="miss-key miss-found" /> partial <i className="miss-key miss-missed" />{" "}
            missed
          </>
        )}
      </p>
      <ol>
        {rows.map((row) => {
          const { pipeline, score, standing, values, error, indexSeconds, queryMs } = row;
          const selected = selectedId === pipeline.id;
          return (
            <li key={pipeline.id} className={`row row-${standing}`}>
              <button
                type="button"
                aria-pressed={selected}
                onClick={() => {
                  onSelect(selected ? null : pipeline.id);
                }}
              >
                {pipelineLabel(pipeline)}
              </button>
              <span className="row-standing">{STANDING_TEXT[standing]}</span>
              {score === null ? (
                <span className="row-error">{error}</span>
              ) : (
                <>
                  <span className="row-score">
                    <span className="row-bar">
                      <span style={{ width: `${String(score * 100)}%` }} />
                    </span>
                    {(score * 100).toFixed(0)}%
                  </span>
                  <MissMap
                    values={values}
                    counted={counted}
                    hovered={hovered}
                    onHover={setHovered}
                  />
                  <span className="row-cost">
                    <span>{amount(indexSeconds)} s to index</span>
                    <span>{amount(queryMs)} ms per question</span>
                  </span>
                </>
              )}
            </li>
          );
        })}
      </ol>
      {ordered.length > FIRST_ROWS && (
        <button
          type="button"
          className="more"
          onClick={() => {
            setExpanded(!expanded);
          }}
        >
          {expanded ? "Show fewer" : `Show all ${String(ordered.length)} pipelines`}
        </button>
      )}
    </section>
  );
}
