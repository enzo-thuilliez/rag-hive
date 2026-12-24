import { useMemo, useState } from "react";
import { Link, useParams } from "react-router";
import { Ranking } from "../components/Ranking";
import { Threads } from "../components/Threads";
import {
  DEMO_QUESTIONS,
  DEMO_RUN_ID,
  QUESTION_KINDS,
  simulateOutcomes,
  type QuestionKind,
} from "../demo/demoRun";
import { useGridSelection } from "../hooks/useGridSelection";
import { selectionToSearch, STAGES, type GridSelection } from "../lib/grid";
import { rankOutcomes } from "../lib/ranking";
import { METRIC_KEYS, METRICS, type Metric } from "../lib/scoring";

const KINDS: readonly (QuestionKind | "all")[] = ["all", ...QUESTION_KINDS.map(([kind]) => kind)];

function verdict(tied: number, total: number): string {
  if (total === 1) return "One pipeline, nothing to compare";
  if (tied === 0) return "A clear winner";
  if (tied === total - 1) return "Too close to call";
  return `${String(tied + 1)} pipelines share the lead`;
}

function SimulatedResults({ selection }: { selection: GridSelection }) {
  const [metric, setMetric] = useState<Metric>("recall");
  const [kind, setKind] = useState<QuestionKind | "all">("all");
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const outcomes = useMemo(() => simulateOutcomes(selection), [selection]);
  const ranking = useMemo(
    () => rankOutcomes(outcomes, DEMO_QUESTIONS, metric, kind),
    [outcomes, metric, kind],
  );
  const leader = ranking[0];
  if (leader?.score == null) {
    return (
      <section className="results-empty">
        <h1>No pipeline finished</h1>
        <p>{leader?.outcome.error}</p>
        <Link to="/">Change the grid</Link>
      </section>
    );
  }
  const tied = ranking.filter(({ standing }) => standing === "tied").length;
  const scored = ranking.filter(({ score }) => score !== null).length;
  const counted = DEMO_QUESTIONS.map((question) => kind === "all" || question.kind === kind);
  const questionCount = counted.filter(Boolean).length;

  return (
    <div className="results-page">
      <section className="verdict">
        <div className="verdict-text">
          <p>Simulated run with made-up scores</p>
          <h1>{verdict(tied, scored)}</h1>
          <p>
            {tied > 0
              ? `${String(questionCount)} questions aren't enough to separate the leader from ${String(tied)} other ${tied === 1 ? "pipeline" : "pipelines"}. Pick the cheapest of them, or add questions.`
              : `It beats every other pipeline on ${String(questionCount)} questions, beyond resampling noise.`}
          </p>
        </div>
        <div className="verdict-leader">
          <p className="verdict-score">
            {(leader.score * 100).toFixed(0)}
            <span>%</span>
          </p>
          <p>
            {METRICS[metric].label}: {METRICS[metric].hint}
          </p>
          <ol>
            {STAGES.map((stage) => (
              <li key={stage}>{leader.outcome.pipeline[stage]}</li>
            ))}
          </ol>
        </div>
      </section>

      <div className="filters">
        <fieldset>
          <legend>Score</legend>
          {METRIC_KEYS.map((candidate) => (
            <button
              key={candidate}
              type="button"
              aria-pressed={metric === candidate}
              onClick={() => {
                setMetric(candidate);
              }}
            >
              {METRICS[candidate].label}
            </button>
          ))}
        </fieldset>
        <fieldset className="filters-kinds">
          <legend>Questions</legend>
          {KINDS.map((candidate) => (
            <button
              key={candidate}
              type="button"
              aria-pressed={kind === candidate}
              onClick={() => {
                setKind(candidate);
              }}
            >
              {candidate}
            </button>
          ))}
        </fieldset>
      </div>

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

      <Ranking
        ranking={ranking}
        questions={DEMO_QUESTIONS}
        counted={counted}
        selectedId={selectedId}
        onSelect={setSelectedId}
      />
    </div>
  );
}

/** Results of one run. Only the simulated run has any until the backend serves reports. */
export function ResultsPage() {
  const { runId = DEMO_RUN_ID } = useParams();
  const selection = useGridSelection();
  return (
    <>
      <title>Results · RAG Hive</title>
      {runId === DEMO_RUN_ID ? (
        <SimulatedResults key={selectionToSearch(selection)} selection={selection} />
      ) : (
        <section className="results-empty">
          <h1>No results for {runId}</h1>
          <p>The backend can&apos;t run pipelines or serve reports yet.</p>
          <Link to={`/runs/${DEMO_RUN_ID}/results`}>See simulated results</Link>
        </section>
      )}
    </>
  );
}
