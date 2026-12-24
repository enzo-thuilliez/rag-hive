import { useState } from "react";
import type { DemoQuestion } from "../demo/demoRun";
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
  const cost = ({ outcome }: RankedOutcome) =>
    outcome.error !== null ? Infinity : order === "index" ? outcome.indexSeconds : outcome.queryMs;
  return [...ranking].sort((a, b) => cost(a) - cost(b));
}

const TICK = 10;

interface MissMapProps {
  ranks: readonly (number | null)[];
  /** Whether each question counts under the current filter. */
  counted: readonly boolean[];
  hovered: number | null;
  onHover: (question: number | null) => void;
}

/** One tick per question: tall when its passage came first, short in the top 5, flat when missed. */
function MissMap({ ranks, counted, hovered, onHover }: MissMapProps) {
  return (
    <svg
      className="misses"
      viewBox={`0 0 ${String(ranks.length * TICK)} 24`}
      preserveAspectRatio="none"
      aria-hidden="true"
      onPointerMove={(event) => {
        const box = event.currentTarget.getBoundingClientRect();
        const share = (event.clientX - box.left) / box.width;
        onHover(Math.min(ranks.length - 1, Math.max(0, Math.floor(share * ranks.length))));
      }}
      onPointerLeave={() => {
        onHover(null);
      }}
    >
      {hovered !== null && (
        <rect className="misses-hover" x={hovered * TICK} width={TICK} height={24} />
      )}
      {ranks.map((rank, index) => {
        const level = rank === 1 ? "first" : rank !== null && rank <= 5 ? "found" : "missed";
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

interface RankingProps {
  ranking: readonly RankedOutcome[];
  questions: readonly DemoQuestion[];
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
  const running = ranking.filter(({ outcome }) => outcome.error === null);
  const missedBy = running.filter(({ outcome }) => {
    const rank = hovered === null ? null : (outcome.ranks[hovered] ?? null);
    return rank === null || rank > 5;
  }).length;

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
            Question {question.id}: missed by {missedBy} of {running.length} pipelines
          </>
        ) : (
          <>
            One tick per question: <i className="miss-key miss-first" /> passage ranked first{" "}
            <i className="miss-key miss-found" /> in the top 5{" "}
            <i className="miss-key miss-missed" /> missed
          </>
        )}
      </p>
      <ol>
        {rows.map(({ outcome, score, standing }) => {
          const { pipeline, ranks, error, indexSeconds, queryMs } = outcome;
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
                  <MissMap ranks={ranks} counted={counted} hovered={hovered} onHover={setHovered} />
                  <span className="row-cost">
                    <span>{indexSeconds} s to index</span>
                    <span>{queryMs} ms per question</span>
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
