import { useState, type ReactNode } from "react";
import { NO_EMBEDDER, STAGES } from "../lib/grid";
import type { RankedOutcome } from "../lib/ranking";
import { Ranking, type RankingQuestion } from "./Ranking";
import { Threads } from "./Threads";

function verdict(tied: number, total: number): string {
  if (total === 1) return "One pipeline, nothing to compare";
  if (tied === 0) return "A clear winner";
  if (tied === total - 1) return "Too close to call";
  return `${String(tied + 1)} pipelines share the lead`;
}

interface ChoicesProps {
  legend: string;
  className?: string;
  /** Value and label of each choice. */
  choices: readonly (readonly [value: string, label: string])[];
  chosen: string;
  onChoose: (value: string) => void;
}

/** A row of buttons, one of them pressed. */
export function Choices({ legend, className, choices, chosen, onChoose }: ChoicesProps) {
  return (
    <fieldset className={className}>
      <legend>{legend}</legend>
      {choices.map(([value, label]) => (
        <button
          key={value}
          type="button"
          aria-pressed={value === chosen}
          onClick={() => {
            onChoose(value);
          }}
        >
          {label}
        </button>
      ))}
    </fieldset>
  );
}

interface ResultsViewProps {
  /** Line above the verdict: which run this is. */
  about: string;
  ranking: readonly RankedOutcome[];
  questions: readonly RankingQuestion[];
  /** Whether each question counts under the current filter. */
  counted: readonly boolean[];
  /** What the big number measures. */
  metric: string;
  /** Text of the Reporter, for a real run. */
  summary?: string;
  /** Controls that change the ranking. */
  filters: ReactNode;
  /** Shown after the ranking. */
  children?: ReactNode;
}

/** The verdict on a run, then its pipelines as threads and as a ranking. */
export function ResultsView(props: ResultsViewProps) {
  const { about, ranking, questions, counted, metric, summary, filters, children } = props;
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [leader] = ranking;
  const tied = ranking.filter(({ standing }) => standing === "tied").length;
  const scored = ranking.filter(({ score }) => score !== null).length;
  const questionCount = String(counted.filter(Boolean).length);

  return (
    <div className="results-page">
      {leader?.score == null ? (
        <section className="results-empty">
          <h1>No pipeline to rank</h1>
          <p>{leader?.error}</p>
        </section>
      ) : (
        <section className="verdict">
          <div className="verdict-text">
            <p>{about}</p>
            <h1>{verdict(tied, scored)}</h1>
            <p>
              {tied > 0
                ? `${questionCount} questions aren't enough to separate the leader from ${String(tied)} other ${tied === 1 ? "pipeline" : "pipelines"}. Pick the cheapest of them, or add questions.`
                : scored > 1 &&
                  `It beats every other pipeline on ${questionCount} questions, beyond resampling noise.`}
            </p>
          </div>
          <div className="verdict-leader">
            <p className="verdict-score">
              {(leader.score * 100).toFixed(0)}
              <span>%</span>
            </p>
            <p>{metric}</p>
            <ol>
              {STAGES.filter((stage) => leader.pipeline[stage] !== NO_EMBEDDER).map((stage) => (
                <li key={stage}>{leader.pipeline[stage]}</li>
              ))}
            </ol>
          </div>
        </section>
      )}

      <div className="filters">{filters}</div>

      {summary !== undefined && (
        <section className="summary">
          <h2>The Reporter&apos;s take</h2>
          <p>{summary}</p>
        </section>
      )}

      {scored > 1 && (
        <section className="threads-section">
          <h2>Follow the threads</h2>
          <p>
            Each thread is a pipeline, passing through its components to its score. Components show
            the average of every pipeline using them; pick one to follow it.
          </p>
          <p className="threads-legend">
            <i className="key-leader" /> leader <i className="key-tied" /> tied with it{" "}
            <i className="key-behind" /> behind
          </p>
          <Threads ranking={ranking} selectedId={selectedId} />
        </section>
      )}

      <Ranking
        ranking={ranking}
        questions={questions}
        counted={counted}
        selectedId={selectedId}
        onSelect={setSelectedId}
      />
      {children}
    </div>
  );
}
