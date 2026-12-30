import { useCallback, useState, type ReactNode } from "react";
import type { RankedOutcome } from "../lib/ranking";
import { Bee } from "./Bee";
import { Ranking, type RankingQuestion } from "./Ranking";
import { Verdict } from "./results/Verdict";
import { Threads } from "./Threads";

interface ResultsViewProps {
  /** Line above the verdict: which run this is. */
  about: ReactNode;
  ranking: readonly RankedOutcome[];
  questions: readonly RankingQuestion[];
  /** Whether each question counts under the current filter. */
  counted: readonly boolean[];
  /** Short name of the score. */
  metricLabel: string;
  /** Text of the Reporter, for a real run. */
  summary?: string;
  /** Controls that change the ranking. */
  filters: ReactNode;
  /** Whether another ranking is on its way. */
  pending?: boolean;
  /** Address of a question's page, for a run that has one. */
  questionPath?: (id: string) => string;
  /** Shown after the ranking. */
  children?: ReactNode;
}

/** The verdict on a run, then its pipelines as threads and as a ranking. */
export function ResultsView(props: ResultsViewProps) {
  const { about, ranking, questions, counted, metricLabel, summary, filters, children } = props;
  const { pending = false, questionPath } = props;
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [leader] = ranking;
  const scored = ranking.filter(({ score }) => score !== null).length;

  const showRow = useCallback((id: string) => {
    setSelectedId(id);
    // The row may be one of those the ranking had left out.
    requestAnimationFrame(() => {
      const still = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
      document
        .getElementById(`row-${id}`)
        ?.scrollIntoView({ block: "center", behavior: still ? "auto" : "smooth" });
    });
  }, []);

  return (
    <div className="results-page" aria-busy={pending}>
      {leader?.score == null ? (
        <section className="results-empty">
          <div className="verdict-about">{about}</div>
          <h1>No pipeline to rank</h1>
          <p>
            {leader
              ? "Every pipeline failed. The reasons are below."
              : "This run tried no pipeline. Start another one with more components."}
          </p>
        </section>
      ) : (
        <Verdict
          about={about}
          ranking={ranking}
          leader={leader}
          questionCount={counted.filter(Boolean).length}
          metricLabel={metricLabel}
          onPick={showRow}
        />
      )}

      {summary !== undefined && summary !== "" && (
        <section className="reporter">
          <Bee />
          <div>
            <h2>The Reporter&apos;s take</h2>
            <p>{summary}</p>
          </div>
        </section>
      )}

      <div className={pending ? "filters filters-pending" : "filters"}>{filters}</div>

      {scored > 1 && <Threads ranking={ranking} selectedId={selectedId} onSelect={setSelectedId} />}

      {ranking.length > 0 && (
        <Ranking
          ranking={ranking}
          questions={questions}
          counted={counted}
          selectedId={selectedId}
          onSelect={setSelectedId}
          questionPath={questionPath}
        />
      )}
      {children}
    </div>
  );
}
