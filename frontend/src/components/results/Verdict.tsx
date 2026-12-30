import type { ReactNode } from "react";
import { pipelineLabel } from "../../lib/grid";
import { amount, quickest, type RankedOutcome } from "../../lib/ranking";
import { HoneyJar } from "./HoneyJar";
import { Recipe } from "./Recipe";

function headline(tied: number, scored: number): string {
  if (scored === 1) return "One pipeline, nothing to compare";
  if (tied === 0) return "A clear winner";
  if (tied === scored - 1) return "Too close to call";
  return `${String(tied + 1)} pipelines share the lead`;
}

const plural = (count: number, word: string) => `${String(count)} ${word}${count === 1 ? "" : "s"}`;

function meaning(tied: number, scored: number, questions: number): string {
  if (scored === 1)
    return "There is no other pipeline to beat. Start a run with more components to know whether this score is any good.";
  const asked = plural(questions, "question");
  if (tied === 0)
    return `It beats every other pipeline on ${asked}, beyond resampling noise. Use its recipe.`;
  return `${asked} ${questions === 1 ? "isn't" : "aren't"} enough to separate the leader from ${plural(tied, "other pipeline")}. Take the one that costs you least, or add questions to split them.`;
}

interface VerdictProps {
  /** Which run this is, above the headline. */
  about: ReactNode;
  ranking: readonly RankedOutcome[];
  /** The best pipeline. */
  leader: RankedOutcome;
  /** How many questions count under the current filter. */
  questionCount: number;
  /** Short name of the score. */
  metricLabel: string;
  /** Shows a pipeline in the ranking. */
  onPick: (id: string) => void;
}

/** Among pipelines nothing separates, the quickest ones: the only difference left is the cost. */
function Picks({ ranking, onPick }: Pick<VerdictProps, "ranking" | "onPick">) {
  const even = ranking.filter(({ standing }) => standing === "leader" || standing === "tied");
  const query = quickest(even, "queryMs");
  const index = quickest(even, "indexSeconds");
  if (even.length < 2 || !query || !index) return null;
  const asking = `${amount(query.queryMs)} ms per question`;
  const indexing = `${amount(index.indexSeconds)} s to index`;
  const picks =
    query === index
      ? [{ what: "Fastest to index and to query", row: query, cost: `${indexing}, ${asking}` }]
      : [
          { what: "Fastest to query", row: query, cost: asking },
          { what: "Fastest to index", row: index, cost: indexing },
        ];
  return (
    <ul className="picks" aria-label="Quickest of the pipelines in the lead">
      {picks.map(({ what, row, cost }) => (
        <li key={what}>
          <button
            type="button"
            onClick={() => {
              onPick(row.pipeline.id);
            }}
          >
            <span>{what}</span>
            <b>{pipelineLabel(row.pipeline)}</b>
            <span>{cost}</span>
          </button>
        </li>
      ))}
    </ul>
  );
}

/** Who won, how sure that is and what to do about it, next to a cell filled to the best score. */
export function Verdict(props: VerdictProps) {
  const { about, ranking, leader, questionCount, metricLabel, onPick } = props;
  const tied = ranking.filter(({ standing }) => standing === "tied").length;
  const failed = ranking.filter(({ score }) => score === null).length;
  const scored = ranking.length - failed;
  const title = headline(tied, scored);
  return (
    <section className="verdict">
      <div className="verdict-text">
        <div className="verdict-about">{about}</div>
        <h1 key={title} className="stretch">
          {title}
        </h1>
        <p className="verdict-meaning">{meaning(tied, scored, questionCount)}</p>
        <Picks ranking={ranking} onPick={onPick} />
        {failed > 0 && (
          <p>
            {failed} of {plural(ranking.length, "pipeline")} failed. The end of the ranking says
            why.
          </p>
        )}
      </div>
      <div className="verdict-leader">
        <HoneyJar score={leader.score ?? 0} label={metricLabel} />
        <Recipe pipeline={leader.pipeline} />
      </div>
    </section>
  );
}
