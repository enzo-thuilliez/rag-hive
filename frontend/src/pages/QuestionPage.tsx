import { useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties } from "react";
import {
  Link,
  NavigationType,
  useLocation,
  useNavigate,
  useNavigationType,
  useParams,
  type Location,
} from "react-router";
import {
  getQuestion,
  type PipelineHits,
  type QuestionDetail,
  type QuestionHit,
} from "../api/questions";
import type { ResultQuestion, RunResults } from "../api/results";
import { useComb } from "../comb/scene";
import { PdfPage } from "../components/PdfPage";
import { ProblemPanel } from "../components/ProblemPanel";
import { useFlip } from "../hooks/useFlip";
import { useRunResults } from "../hooks/useRunResults";
import { explainFinding, findingOf, firstFound, pagesOf, type Finding } from "../lib/finding";
import { pipelineLabel } from "../lib/grid";
import { toPipeline } from "../lib/ranking";

const EXCERPT_LENGTH = 260;
/** Chunks shown before asking for more: some pipelines retrieve fifty. */
const FIRST_HITS = 10;
/** Pipelines shown per group before asking for more. */
const FIRST_FINDERS = 8;

const WHOLE_RUN = { metric: null, questionType: null };

function verdictOn(pipeline: PipelineHits, passageCount: number): string {
  if (pipeline.error !== null) return "Failed";
  const rank = firstFound(pipeline);
  if (rank === null) return "Missed it";
  const found = new Set(pipeline.hits.flatMap(({ passages }) => passages)).size;
  const share = passageCount > 1 ? `, ${String(found)} of ${String(passageCount)} passages` : "";
  return `Found at rank ${String(rank)}${share}`;
}

function excerpt(text: string): string {
  return text.length > EXCERPT_LENGTH ? `${text.slice(0, EXCERPT_LENGTH).trimEnd()}…` : text;
}

const GROUPS: readonly [finding: Finding, title: string][] = [
  ["found", "Found it"],
  ["missed", "Missed it"],
  ["failed", "Didn't run"],
];

interface FinderGroupProps {
  title: string;
  finding: Finding;
  pipelines: readonly PipelineHits[];
  passageCount: number;
  chosenId: string | undefined;
  nameOf: (id: string) => string;
  onChoose: (id: string) => void;
}

function FinderGroup(props: FinderGroupProps) {
  const { title, finding, pipelines, passageCount, chosenId, nameOf, onChoose } = props;
  const [all, setAll] = useState(false);
  if (pipelines.length === 0) return null;
  const shown = all ? pipelines : pipelines.slice(0, FIRST_FINDERS);
  return (
    <>
      <h3>
        {title} <span>{pipelines.length}</span>
      </h3>
      <ul>
        {shown.map((pipeline) => (
          <li key={pipeline.pipelineId}>
            <button
              type="button"
              className={`finder finder-${finding}`}
              aria-pressed={pipeline.pipelineId === chosenId}
              onClick={() => {
                onChoose(pipeline.pipelineId);
              }}
            >
              <i
                className="rank-cell"
                data-mark={finding === "failed" ? "!" : (firstFound(pipeline) ?? "")}
                aria-hidden="true"
              />
              <b>{nameOf(pipeline.pipelineId)}</b>
              <span>{verdictOn(pipeline, passageCount)}</span>
            </button>
          </li>
        ))}
      </ul>
      {pipelines.length > FIRST_FINDERS && (
        <button
          type="button"
          className="btn btn-line btn-small"
          onClick={() => {
            setAll(!all);
          }}
        >
          {all ? "Show fewer" : `Show all ${String(pipelines.length)}`}
        </button>
      )}
    </>
  );
}

/** A name per chunk that is the same in every pipeline, so a shared chunk can be followed. */
function withNames(hits: readonly QuestionHit[]): { hit: QuestionHit; name: string }[] {
  const seen = new Map<string, number>();
  return hits.map((hit) => {
    const text = `${String(hit.page)}-${String(hit.pageEnd)}-${hit.text}`;
    const copy = seen.get(text) ?? 0;
    seen.set(text, copy + 1);
    return { hit, name: `${text}-${String(copy)}` };
  });
}

interface QuestionBodyProps {
  detail: QuestionDetail;
  results: RunResults | null;
}

function QuestionBody({ detail, results }: QuestionBodyProps) {
  const { documentId, passages } = detail;
  const ranked = useMemo(
    () =>
      [...detail.pipelines].sort((a, b) => {
        const place = (one: PipelineHits) =>
          one.error !== null ? Infinity : (firstFound(one) ?? Number.MAX_SAFE_INTEGER);
        return place(a) === place(b) ? 0 : place(a) - place(b);
      }),
    [detail],
  );
  const [pipelineId, setPipelineId] = useState(ranked[0]?.pipelineId);
  const [hitIndex, setHitIndex] = useState<number | null>(null);
  const [passageIndex, setPassageIndex] = useState(0);
  const [allHits, setAllHits] = useState(false);

  const documentRef = useRef<HTMLElement>(null);

  // On a phone the page is above the chunks: go back up to it, or a tap seems to do nothing.
  const showDocument = () => {
    if (window.innerWidth > 760) return;
    const still = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    documentRef.current?.scrollIntoView({ behavior: still ? "auto" : "smooth" });
  };

  const chosen = ranked.find((pipeline) => pipeline.pipelineId === pipelineId);
  const hit = hitIndex === null ? undefined : chosen?.hits[hitIndex];
  const passage = passages[passageIndex];
  const page = hit?.page ?? passage?.page ?? 1;
  const nameOf = (id: string) => {
    const pipeline = results?.ranking.find((row) => row.pipeline.id === id)?.pipeline;
    return pipeline ? pipelineLabel(toPipeline(pipeline)) : id;
  };

  const named = withNames(chosen?.hits ?? []);
  // The chunk that answers is always among those shown.
  const first = Math.max(FIRST_HITS, chosen ? (firstFound(chosen) ?? 0) : 0);
  const shown = allHits ? named : named.slice(0, first);
  const list = useFlip<HTMLOListElement>(`${String(pipelineId)} ${String(shown.length)}`);

  return (
    <div className="question-body">
      <section className="question-pipelines">
        <div className={ranked.length > FIRST_FINDERS ? undefined : "question-stays"}>
          <h2>Who found it</h2>
          <p>
            A pipeline finds the answer when a chunk it retrieved completes an expected passage, at
            any rank. The number is that rank: a score can ask for a better one.
          </p>
          {GROUPS.map(([finding, title]) => (
            <FinderGroup
              key={finding}
              title={title}
              finding={finding}
              pipelines={ranked.filter((pipeline) => findingOf(pipeline) === finding)}
              passageCount={passages.length}
              chosenId={pipelineId}
              nameOf={nameOf}
              onChoose={(id) => {
                setPipelineId(id);
                setHitIndex(null);
                setAllHits(false);
              }}
            />
          ))}
        </div>
      </section>
      <section className="question-hits">
        <h2>What it retrieved</h2>
        {chosen && (
          <p key={chosen.pipelineId} className="hits-verdict" role="status">
            {chosen.error ?? explainFinding(chosen, passages)}
          </p>
        )}
        <ol ref={list}>
          {shown.map(({ hit: one, name }, index) => (
            <li key={name} data-flip={name}>
              <button
                type="button"
                className={one.passages.length > 0 ? "hit hit-found" : "hit"}
                aria-pressed={index === hitIndex}
                onClick={() => {
                  setHitIndex(index === hitIndex ? null : index);
                  showDocument();
                }}
              >
                <span className="hit-head">
                  <b className="rank-cell">{index + 1}</b> <span>{pagesOf(one)}</span>
                  {one.passages.length > 0 && <em>has the passage</em>}
                </span>
                <span className="hit-text">{excerpt(one.text)}</span>
              </button>
            </li>
          ))}
        </ol>
        {named.length > first && (
          <button
            type="button"
            className="btn btn-line btn-small"
            onClick={() => {
              setAllHits(!allHits);
            }}
          >
            {allHits ? "Show fewer" : `Show all ${String(named.length)} chunks`}
          </button>
        )}
      </section>
      <section ref={documentRef} className="question-document" aria-label="Document">
        <div className="question-stays">
          <div className="question-pages">
            {passages.map((one, index) => (
              <button
                key={index}
                type="button"
                aria-pressed={hit === undefined && index === passageIndex}
                onClick={() => {
                  setHitIndex(null);
                  setPassageIndex(index);
                }}
              >
                Passage{passages.length > 1 && ` ${String(index + 1)}`}, page {one.page}
              </button>
            ))}
          </div>
          {!hit && passage && (
            <blockquote key={passageIndex} className="question-passage">
              {passage.text}
            </blockquote>
          )}
          {hit?.bbox === null && (
            <p>This parser gives no position, so the chunk can&apos;t be outlined.</p>
          )}
          <PdfPage
            documentId={documentId}
            page={page}
            passages={passages.filter((one) => one.page === page).flatMap(({ boxes }) => boxes)}
            chunk={hit?.bbox ?? null}
          />
          {passages.some(({ boxes, page: at }) => boxes.length === 0 && at === page) && (
            <p>The passage can&apos;t be located on this page: its text layer reads differently.</p>
          )}
        </div>
      </section>
    </div>
  );
}

/** Keys belong to whatever is being edited or stepped through, if anything is. */
function isBusyWithKeys(target: EventTarget | null): boolean {
  return (
    target instanceof HTMLElement &&
    target.closest("input, textarea, select, [role=slider], [contenteditable]") !== null
  );
}

interface NeighboursProps {
  runId: string;
  questions: readonly ResultQuestion[];
  questionId: string;
}

/** Steps to the previous and next question of the run, also with the arrow keys. */
function Neighbours({ runId, questions, questionId }: NeighboursProps) {
  const navigate = useNavigate();
  const index = questions.findIndex(({ id }) => id === questionId);
  const pathTo = (at: number) => {
    const question = index < 0 ? undefined : questions[at];
    return question
      ? `/runs/${encodeURIComponent(runId)}/questions/${encodeURIComponent(question.id)}`
      : null;
  };
  const previous = pathTo(index - 1);
  const next = pathTo(index + 1);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
      if (event.defaultPrevented || isBusyWithKeys(event.target)) return;
      const to = event.key === "ArrowLeft" ? previous : event.key === "ArrowRight" ? next : null;
      if (to === null) return;
      event.preventDefault();
      void navigate(to, { replace: true, state: { from: to === next ? 1 : -1 } });
    };
    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("keydown", onKey);
    };
  }, [navigate, previous, next]);

  if (index < 0) return null;
  const step = (label: string, to: string | null, from: number) =>
    to === null ? (
      <span className="btn btn-line btn-small question-end" aria-hidden="true">
        {label}
      </span>
    ) : (
      <Link className="btn btn-line btn-small" to={to} replace state={{ from }}>
        {label}
      </Link>
    );
  return (
    <nav className="question-steps" aria-label="Questions">
      <span>
        Question {index + 1} of {questions.length}
      </span>
      {step("Previous", previous, -1)}
      {step("Next", next, 1)}
      <small>or the arrow keys</small>
    </nav>
  );
}

function QuestionSkeleton() {
  return (
    <div className="question-body skeleton">
      <p role="status" className="sr-only">
        Loading the question
      </p>
      {[4, 5, 0].map((rows, index) => (
        <section key={index} aria-hidden="true">
          {rows === 0 ? (
            <i className="bone bone-page" />
          ) : (
            Array.from({ length: rows }, (_, row) => <i key={row} className="bone bone-row" />)
          )}
        </section>
      ))}
    </div>
  );
}

function Question({ runId, questionId }: { runId: string; questionId: string }) {
  const { results, error: resultsError } = useRunResults(runId, WHOLE_RUN);
  const [detail, setDetail] = useState<QuestionDetail | null>(null);
  const [error, setError] = useState<unknown>(null);
  const [attempt, setAttempt] = useState(0);
  const pushed = useNavigationType() !== NavigationType.Pop;
  const { state } = useLocation() as Location<{ from?: number } | null>;

  useEffect(() => {
    const controller = new AbortController();
    getQuestion(runId, questionId, controller.signal).then(
      (loaded) => {
        setDetail(loaded);
        setError(null);
      },
      (reason: unknown) => {
        if (!controller.signal.aborted) setError(reason);
      },
    );
    return () => {
      controller.abort();
    };
  }, [runId, questionId, attempt]);

  useLayoutEffect(() => {
    if (pushed) window.scrollTo(0, 0);
  }, [pushed]);

  const running = detail?.pipelines.filter((one) => one.error === null) ?? [];
  const finders = running.filter((one) => findingOf(one) === "found").length;
  useComb("violet", running.length > 0 ? finders / running.length : 0);

  const back = `/runs/${encodeURIComponent(runId)}/results`;
  if (error !== null)
    return (
      <section className="results-empty">
        <ProblemPanel
          level={1}
          error={error}
          onRetry={() => {
            setAttempt(attempt + 1);
          }}
        >
          <Link to={back}>Back to the results</Link>
        </ProblemPanel>
      </section>
    );

  const known = results?.questions ?? [];
  // The ranking, when it is already here, knows the question before its detail arrives.
  const text = detail?.text ?? known.find(({ id }) => id === questionId)?.text;
  return (
    <div className="question-page">
      <header className="question-head" style={{ "--from": state?.from ?? 0 } as CSSProperties}>
        <div className="question-way">
          <Link to={back} state={{ back: true }}>
            Back to the results
          </Link>
          <Neighbours runId={runId} questions={known} questionId={questionId} />
        </div>
        {text === undefined ? <i className="bone bone-title" /> : <h1>{text}</h1>}
        {detail && (
          <div className="question-facts">
            <p>
              <span>Expected answer</span> {detail.answer}
            </p>
            <p className="question-count">
              Found by {finders} of {running.length} pipelines
            </p>
          </div>
        )}
      </header>
      {detail && (results !== null || resultsError !== null) ? (
        <QuestionBody detail={detail} results={results} />
      ) : (
        <QuestionSkeleton />
      )}
    </div>
  );
}

/** One question of a run: the passage on its page, and which pipelines found it. */
export function QuestionPage() {
  const { runId = "", questionId = "" } = useParams();
  return (
    <>
      <title>Question · RAG Hive</title>
      <Question key={`${runId} ${questionId}`} runId={runId} questionId={questionId} />
    </>
  );
}
