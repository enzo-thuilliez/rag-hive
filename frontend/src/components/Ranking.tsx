import { useState } from "react";
import { Link, useNavigate } from "react-router";
import { useFlip } from "../hooks/useFlip";
import { useSeen } from "../hooks/useSeen";
import { pipelineLabel } from "../lib/grid";
import { explain } from "../lib/problem";
import { amount, percent, type RankedOutcome } from "../lib/ranking";
import { CopyCommand } from "./CopyCommand";
import { Choices } from "./results/Choices";
import { MissLegend, MissMap } from "./results/MissMap";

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
  return [...ranking].sort((a, b) => (cost(a) === cost(b) ? 0 : cost(a) - cost(b)));
}

const STANDING_TEXT = {
  leader: "Leader",
  tied: "Tied",
  behind: "Behind",
  failed: "Failed",
} as const;

/** A question as named in the ranking. */
export interface RankingQuestion {
  id: string;
  /** The question itself, when there is one to show. */
  text?: string;
}

const nameOf = ({ id, text }: RankingQuestion) => text ?? `Question ${id}`;

interface DetailProps {
  row: RankedOutcome;
  questions: readonly RankingQuestion[];
  counted: readonly boolean[];
  questionPath?: ((id: string) => string) | undefined;
}

/** The questions a pipeline didn't get in full, by name. */
function RowDetail({ row, questions, counted, questionPath }: DetailProps) {
  const lost = questions
    .map((question, index) => ({ question, value: row.values[index] ?? 0, index }))
    .filter(({ value, index }) => value < 1 && counted[index] === true);
  if (lost.length === 0) return <p className="row-detail">It got every question in full.</p>;
  return (
    <div className="row-detail">
      <p>Questions it didn&apos;t get in full:</p>
      <ul>
        {lost.map(({ question, value }) => (
          <li key={question.id}>
            {questionPath ? (
              <Link to={questionPath(question.id)}>{nameOf(question)}</Link>
            ) : (
              nameOf(question)
            )}{" "}
            <b>{value === 0 ? "missed" : percent(value)}</b>
          </li>
        ))}
      </ul>
    </div>
  );
}

function Failure({ error }: { error: string }) {
  const { detail, command } = explain(error);
  return (
    <div className="row-error">
      <p>{detail}</p>
      {command !== null && <CopyCommand command={command} />}
    </div>
  );
}

interface RankingProps {
  ranking: readonly RankedOutcome[];
  questions: readonly RankingQuestion[];
  counted: readonly boolean[];
  selectedId: string | null;
  onSelect: (id: string | null) => void;
  /** Address of a question's page, for a run that has one. */
  questionPath?: ((id: string) => string) | undefined;
}

/** Every pipeline with its place, its score, the questions it missed and what it costs to run. */
export function Ranking(props: RankingProps) {
  const { ranking, questions, counted, selectedId, onSelect, questionPath } = props;
  const [order, setOrder] = useState<Order>("score");
  const [expanded, setExpanded] = useState(false);
  const [hovered, setHovered] = useState<number | null>(null);
  const [seenRef, seen] = useSeen();
  const navigate = useNavigate();

  const ordered = inOrder(ranking, order);
  // A pipeline picked elsewhere is always here to be seen.
  const rows = ordered.filter(
    ({ pipeline }, index) => expanded || index < FIRST_ROWS || pipeline.id === selectedId,
  );
  const list = useFlip<HTMLOListElement>(
    `${rows.map(({ pipeline }) => pipeline.id).join()} ${String(selectedId)}`,
  );
  const running = ranking.filter(({ error }) => error === null);
  const partial = running.some(({ values }) => values.some((value) => value > 0 && value < 1));

  const describe = (row: RankedOutcome, index: number): string => {
    const question = questions[index];
    if (!question) return "";
    const value = row.values[index] ?? 0;
    const got = value === 1 ? "Full score" : value === 0 ? "Missed" : `Scored ${percent(value)}`;
    const missed = running.filter(({ values }) => !values[index]).length;
    return `${nameOf(question)} ${got} here. Missed by ${String(missed)} of ${String(running.length)} pipelines.`;
  };

  return (
    <section ref={seenRef} className={seen ? "ranking ranking-seen" : "ranking"}>
      <div className="ranking-head">
        <h2>Who missed what</h2>
        <Choices
          legend="Order by"
          choices={ORDER_KEYS.map((candidate) => [candidate, ORDERS[candidate]])}
          chosen={order}
          onChoose={(value) => {
            setOrder(ORDER_KEYS.find((candidate) => candidate === value) ?? order);
          }}
        />
      </div>
      <div className="ranking-legend">
        <p>One cell per question, always in the same order. Open a pipeline to name its misses.</p>
        <MissLegend partial={partial} />
      </div>
      <div className="row row-titles" aria-hidden="true">
        <span className="row-place">Place</span>
        <span className="row-name">Pipeline</span>
        <span className="row-score">Score</span>
        <span className="misses">Questions</span>
        <span className="row-cost">
          <span>To index</span>
          <span>Per question</span>
        </span>
      </div>
      <ol ref={list}>
        {rows.map((row) => {
          const { pipeline, score, standing, values, error, indexSeconds, queryMs } = row;
          const selected = selectedId === pipeline.id;
          const label = pipelineLabel(pipeline);
          return (
            <li
              key={pipeline.id}
              id={`row-${pipeline.id}`}
              data-flip={pipeline.id}
              className={`row row-${standing}`}
            >
              <span className="row-place">
                <i aria-hidden="true">{score === null ? "!" : ranking.indexOf(row) + 1}</i>
                <span>{STANDING_TEXT[standing]}</span>
              </span>
              {score === null ? (
                <>
                  <span className="row-name">{label}</span>
                  <Failure error={error ?? ""} />
                </>
              ) : (
                <>
                  <button
                    type="button"
                    className="row-name"
                    aria-expanded={selected}
                    onClick={() => {
                      onSelect(selected ? null : pipeline.id);
                    }}
                  >
                    {label}
                  </button>
                  <span className="row-score">
                    <b>{percent(score)}</b>
                    <span className="row-bar">
                      <span style={{ transform: `scaleX(${String(score)})` }} />
                    </span>
                  </span>
                  <MissMap
                    values={values}
                    counted={counted}
                    label={`Questions of ${label}`}
                    hovered={hovered}
                    onHover={setHovered}
                    describe={(index) => describe(row, index)}
                    onOpen={
                      questionPath &&
                      ((index) => {
                        const question = questions[index];
                        if (question) void navigate(questionPath(question.id));
                      })
                    }
                  />
                  <span className="row-cost">
                    <span className={order === "index" ? "row-cost-first" : undefined}>
                      {amount(indexSeconds)} s <small>to index</small>
                    </span>
                    <span className={order === "query" ? "row-cost-first" : undefined}>
                      {amount(queryMs)} ms <small>per question</small>
                    </span>
                  </span>
                  {selected && (
                    <RowDetail
                      row={row}
                      questions={questions}
                      counted={counted}
                      questionPath={questionPath}
                    />
                  )}
                </>
              )}
            </li>
          );
        })}
      </ol>
      {ordered.length > FIRST_ROWS && (
        <button
          type="button"
          className="btn btn-line"
          aria-expanded={expanded}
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
