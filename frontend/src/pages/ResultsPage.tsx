import { useCallback, useEffect, useLayoutEffect, useMemo, useState } from "react";
import {
  Link,
  NavigationType,
  useLocation,
  useNavigationType,
  useParams,
  useSearchParams,
  type Location,
} from "react-router";
import { ApiError } from "../api/client";
import type { ResultsQuery, RunResults } from "../api/results";
import { useComb } from "../comb/scene";
import { ProblemPanel } from "../components/ProblemPanel";
import { QuestionList } from "../components/QuestionList";
import { Choices } from "../components/results/Choices";
import { ResultsSkeleton } from "../components/results/ResultsSkeleton";
import { ResultsView } from "../components/ResultsView";
import { Waggle } from "../components/Waggle";
import {
  DEMO_QUESTIONS,
  DEMO_RUN_ID,
  QUESTION_KINDS,
  simulateOutcomes,
  type QuestionKind,
} from "../demo/demoRun";
import { useGridSelection } from "../hooks/useGridSelection";
import { useRunResults } from "../hooks/useRunResults";
import { selectionToSearch, type GridSelection } from "../lib/grid";
import { familyLabel, metricCutOff, metricFamily, metricLabel, plainMetric } from "../lib/metrics";
import { rankOutcomes, rankResults } from "../lib/ranking";
import { METRIC_KEYS, METRICS, type Metric } from "../lib/scoring";

const ALL = "all";
const KINDS: readonly (QuestionKind | typeof ALL)[] = [
  ALL,
  ...QUESTION_KINDS.map(([kind]) => kind),
];

/** How often to ask again for the results of a run still going on. */
const ASK_AGAIN_MS = 3000;

function SimulatedResults({ selection }: { selection: GridSelection }) {
  const [metric, setMetric] = useState<Metric>("recall");
  const [kind, setKind] = useState<QuestionKind | typeof ALL>(ALL);
  const outcomes = useMemo(() => simulateOutcomes(selection), [selection]);
  const ranking = useMemo(
    () => rankOutcomes(outcomes, DEMO_QUESTIONS, metric, kind),
    [outcomes, metric, kind],
  );
  const counted = useMemo(
    () => DEMO_QUESTIONS.map((question) => kind === ALL || question.kind === kind),
    [kind],
  );
  useComb("violet", ranking[0]?.score ?? 0);
  return (
    <ResultsView
      about={
        <>
          <b className="made-up">Made-up scores</b> Simulated run, for a look around. It says
          nothing about real components.
        </>
      }
      ranking={ranking}
      questions={DEMO_QUESTIONS}
      counted={counted}
      metricLabel={METRICS[metric].label}
      filters={
        <>
          <Choices
            legend="Score"
            choices={METRIC_KEYS.map((name) => [name, METRICS[name].label, METRICS[name].hint])}
            chosen={metric}
            onChoose={(value) => {
              setMetric(METRIC_KEYS.find((name) => name === value) ?? metric);
            }}
          />
          <Choices
            legend="Questions"
            className="choices-kinds"
            choices={KINDS.map((value) => [value, value])}
            chosen={kind}
            onChoose={(value) => {
              setKind(KINDS.find((candidate) => candidate === value) ?? kind);
            }}
          />
          <b className="made-up">Made-up scores</b>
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
  const { metrics, questionTypes } = results;
  // What was asked for, not what is shown: a choice answers at once.
  const metric = query.metric ?? results.metric;
  const family = metricFamily(metric);
  const cutOff = metricCutOff(metric);
  const families = [...new Set(metrics.map(metricFamily))];
  const cutOffs = metrics.filter((name) => metricFamily(name) === family).map(metricCutOff);
  return (
    <>
      <Choices
        legend="Score"
        choices={families.map((name) => [
          name,
          familyLabel(name),
          plainMetric(inFamily(metrics, name, cutOff) ?? name),
        ])}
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
          className="choices-kinds"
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

/** Where each run's results were left, to come back to the same place from a question. */
const leftAt = new Map<string, number>();

function useScrollMemory(runId: string, ready: boolean): void {
  const { state } = useLocation() as Location<{ back?: boolean } | null>;
  const back = useNavigationType() === NavigationType.Pop || state?.back === true;
  useLayoutEffect(() => {
    const top = leftAt.get(runId);
    if (ready && back && top !== undefined) window.scrollTo(0, top);
  }, [runId, ready, back]);
  useEffect(() => {
    if (!ready) return;
    const remember = () => leftAt.set(runId, window.scrollY);
    window.addEventListener("scroll", remember, { passive: true });
    return () => {
      window.removeEventListener("scroll", remember);
    };
  }, [runId, ready]);
}

/** Whether the run simply isn't over yet, which time will fix. */
function isGoingOn(error: unknown): boolean {
  return error instanceof ApiError && error.status === 409 && error.message.includes("not finish");
}

function BackendResults({ runId }: { runId: string }) {
  const [params, setParams] = useSearchParams();
  const query: ResultsQuery = {
    metric: params.get("metric"),
    questionType: params.get("questionType"),
  };
  const { results, error, pending, retry } = useRunResults(runId, query);
  const ranking = useMemo(() => rankResults(results?.ranking ?? []), [results]);
  const counted = useMemo(() => results?.questions.map(() => true) ?? [], [results]);
  const goingOn = isGoingOn(error);
  useComb("violet", ranking[0]?.score ?? 0);
  useScrollMemory(runId, results !== null);

  useEffect(() => {
    if (!goingOn) return;
    const timer = window.setTimeout(retry, ASK_AGAIN_MS);
    return () => {
      window.clearTimeout(timer);
    };
    // `error` changes with each answer, which asks once more.
  }, [goingOn, error, retry]);

  const questionPath = useCallback(
    (id: string) => `/runs/${encodeURIComponent(runId)}/questions/${encodeURIComponent(id)}`,
    [runId],
  );
  const map = `/runs/${encodeURIComponent(runId)}/map`;
  if (goingOn)
    return (
      <section className="results-empty results-waiting">
        <Waggle label="The pipelines are still being tried" />
        <h1>This run is still going on</h1>
        <p>
          The ranking needs every pipeline to be tried and scored. Watch it happen on the live map,
          or stay here: the results open by themselves when they are ready.
        </p>
        <Link className="btn btn-honey" to={map}>
          Open the live map
        </Link>
      </section>
    );
  const problem = error !== null && (
    <ProblemPanel error={error} onRetry={retry} level={results ? 2 : 1}>
      {results ? (
        <button
          type="button"
          className="btn"
          onClick={() => {
            setParams({}, { replace: true });
          }}
        >
          Show the run&apos;s own ranking
        </button>
      ) : (
        <>
          <Link to={map}>Open the live map</Link>
          <Link to="/">Start another run</Link>
        </>
      )}
    </ProblemPanel>
  );
  if (!results)
    return problem ? <section className="results-empty">{problem}</section> : <ResultsSkeleton />;
  return (
    <ResultsView
      about={aboutRun(results)}
      ranking={ranking}
      questions={results.questions}
      counted={counted}
      metricLabel={metricLabel(results.metric)}
      summary={results.summary}
      pending={pending}
      questionPath={questionPath}
      filters={
        <>
          <BackendFilters
            results={results}
            query={query}
            onChange={({ metric, questionType }) => {
              setParams(
                {
                  ...(metric !== null && { metric }),
                  ...(questionType !== null && { questionType }),
                },
                { replace: true },
              );
            }}
          />
          {problem}
        </>
      }
    >
      <QuestionList questionPath={questionPath} questions={results.questions} ranking={ranking} />
    </ResultsView>
  );
}

/** Results of one run: the simulation for the demo id, the backend's ranking otherwise. */
export function ResultsPage() {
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
