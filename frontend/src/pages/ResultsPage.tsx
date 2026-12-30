import { useEffect, useMemo, useState } from "react";
import { Link, useParams } from "react-router";
import { getRunResults, type ResultsQuery, type RunResults } from "../api/results";
import { useComb } from "../comb/scene";
import { QuestionList } from "../components/QuestionList";
import { Choices, ResultsView } from "../components/ResultsView";
import {
  DEMO_QUESTIONS,
  DEMO_RUN_ID,
  QUESTION_KINDS,
  simulateOutcomes,
  type QuestionKind,
} from "../demo/demoRun";
import { useGridSelection } from "../hooks/useGridSelection";
import { selectionToSearch, type GridSelection } from "../lib/grid";
import { describeMetric, familyLabel, metricCutOff, metricFamily } from "../lib/metrics";
import { rankOutcomes, rankResults } from "../lib/ranking";
import { METRIC_KEYS, METRICS, type Metric } from "../lib/scoring";

const ALL = "all";
const KINDS: readonly (QuestionKind | typeof ALL)[] = [
  ALL,
  ...QUESTION_KINDS.map(([kind]) => kind),
];

function SimulatedResults({ selection }: { selection: GridSelection }) {
  const [metric, setMetric] = useState<Metric>("recall");
  const [kind, setKind] = useState<QuestionKind | typeof ALL>(ALL);
  const outcomes = useMemo(() => simulateOutcomes(selection), [selection]);
  const ranking = useMemo(
    () => rankOutcomes(outcomes, DEMO_QUESTIONS, metric, kind),
    [outcomes, metric, kind],
  );
  return (
    <ResultsView
      about="Simulated run with made-up scores"
      ranking={ranking}
      questions={DEMO_QUESTIONS}
      counted={DEMO_QUESTIONS.map((question) => kind === ALL || question.kind === kind)}
      metric={`${METRICS[metric].label}: ${METRICS[metric].hint}`}
      filters={
        <>
          <Choices
            legend="Score"
            choices={METRIC_KEYS.map((key) => [key, METRICS[key].label])}
            chosen={metric}
            onChoose={(value) => {
              setMetric(METRIC_KEYS.find((key) => key === value) ?? metric);
            }}
          />
          <Choices
            legend="Questions"
            className="filters-kinds"
            choices={KINDS.map((value) => [value, value])}
            chosen={kind}
            onChoose={(value) => {
              setKind(KINDS.find((candidate) => candidate === value) ?? kind);
            }}
          />
        </>
      }
    />
  );
}

/** Pick the metric of a family closest to the current cut-off, or its first one. */
function inFamily(metrics: readonly string[], family: string, cutOff: string): string | null {
  const candidates = metrics.filter((metric) => metricFamily(metric) === family);
  return candidates.find((metric) => metricCutOff(metric) === cutOff) ?? candidates[0] ?? null;
}

interface BackendFiltersProps {
  results: RunResults;
  query: ResultsQuery;
  onChange: (query: ResultsQuery) => void;
}

function BackendFilters({ results, query, onChange }: BackendFiltersProps) {
  const { metric, metrics, questionTypes } = results;
  const family = metricFamily(metric);
  const cutOff = metricCutOff(metric);
  const families = [...new Set(metrics.map(metricFamily))];
  const cutOffs = metrics.filter((name) => metricFamily(name) === family).map(metricCutOff);
  return (
    <>
      <Choices
        legend="Score"
        choices={families.map((name) => [name, familyLabel(name)])}
        chosen={family}
        onChoose={(name) => {
          onChange({ ...query, metric: inFamily(metrics, name, cutOff) });
        }}
      />
      {cutOffs.length > 1 && (
        <Choices
          legend={family === "recall tokens" ? "Tokens" : "Top"}
          choices={cutOffs.map((value) => [value, value])}
          chosen={cutOff}
          onChoose={(value) => {
            onChange({ ...query, metric: inFamily(metrics, family, value) });
          }}
        />
      )}
      {questionTypes.length > 1 && (
        <Choices
          legend="Questions"
          className="filters-kinds"
          choices={[ALL, ...questionTypes].map((type) => [type, type.replace("_", " ")])}
          chosen={query.questionType ?? ALL}
          onChoose={(type) => {
            onChange({ ...query, questionType: type === ALL ? null : type });
          }}
        />
      )}
    </>
  );
}

const QUESTION_ORIGIN: Record<RunResults["questionSource"], string> = {
  golden: "reviewed by a person",
  generated: "written by the LLM",
  mixed: "reviewed by a person or written by the LLM",
};

function aboutRun({ documentId, questions, questionSource }: RunResults): string {
  const count = questions.length;
  return `${documentId}, ${String(count)} ${count === 1 ? "question" : "questions"} ${QUESTION_ORIGIN[questionSource]}`;
}

function BackendResults({ runId }: { runId: string }) {
  const [query, setQuery] = useState<ResultsQuery>({ metric: null, questionType: null });
  const [results, setResults] = useState<RunResults | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const controller = new AbortController();
    getRunResults(runId, query, controller.signal).then(setResults, (reason: unknown) => {
      if (!controller.signal.aborted)
        setError(reason instanceof Error ? reason.message : String(reason));
    });
    return () => {
      controller.abort();
    };
  }, [runId, query]);

  const ranking = useMemo(() => rankResults(results?.ranking ?? []), [results]);
  if (error !== null)
    return (
      <section className="results-empty">
        <h1>No results</h1>
        <p role="alert">{error}</p>
        <Link to={`/runs/${encodeURIComponent(runId)}/map`}>Open the live map</Link>
      </section>
    );
  if (!results)
    return (
      <section className="results-empty">
        <p role="status">Loading the results</p>
      </section>
    );
  return (
    <ResultsView
      about={aboutRun(results)}
      ranking={ranking}
      questions={results.questions}
      counted={results.questions.map(() => true)}
      metric={describeMetric(results.metric)}
      summary={results.summary}
      filters={<BackendFilters results={results} query={query} onChange={setQuery} />}
    >
      <QuestionList runId={runId} questions={results.questions} ranking={ranking} />
    </ResultsView>
  );
}

/** Results of one run: the simulation for the demo id, the backend's ranking otherwise. */
export function ResultsPage() {
  useComb("sulphur");
  const { runId = DEMO_RUN_ID } = useParams();
  const selection = useGridSelection();
  return (
    <>
      <title>Results · RAG Hive</title>
      {runId === DEMO_RUN_ID ? (
        <SimulatedResults key={selectionToSearch(selection)} selection={selection} />
      ) : (
        <BackendResults key={runId} runId={runId} />
      )}
    </>
  );
}
