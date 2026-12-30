import { useEffect, useMemo, useState } from "react";
import { Link, useParams } from "react-router";
import {
  getQuestion,
  type PipelineHits,
  type QuestionDetail,
  type QuestionHit,
} from "../api/questions";
import { getRunResults, type ResultPipeline } from "../api/results";
import { useComb } from "../comb/scene";
import { PdfPage } from "../components/PdfPage";
import { pipelineLabel } from "../lib/grid";
import { toPipeline } from "../lib/ranking";

const EXCERPT_LENGTH = 260;

/** Rank of the first chunk that completes an expected passage, or null when none does. */
function firstFound({ hits }: PipelineHits): number | null {
  const index = hits.findIndex(({ passages }) => passages.length > 0);
  return index < 0 ? null : index + 1;
}

function verdictOn(pipeline: PipelineHits, passageCount: number): string {
  if (pipeline.error !== null) return "Failed";
  const rank = firstFound(pipeline);
  if (rank === null) return "Missed it";
  const found = new Set(pipeline.hits.flatMap(({ passages }) => passages)).size;
  const share = passageCount > 1 ? `, ${String(found)} of ${String(passageCount)} passages` : "";
  return `Found at rank ${String(rank)}${share}`;
}

function pagesOf({ page, pageEnd }: QuestionHit): string {
  return page === pageEnd ? `Page ${String(page)}` : `Pages ${String(page)} to ${String(pageEnd)}`;
}

function excerpt(text: string): string {
  return text.length > EXCERPT_LENGTH ? `${text.slice(0, EXCERPT_LENGTH).trimEnd()}…` : text;
}

interface QuestionViewProps {
  runId: string;
  detail: QuestionDetail;
  pipelines: ReadonlyMap<string, ResultPipeline>;
}

function QuestionView({ runId, detail, pipelines }: QuestionViewProps) {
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
  const [passagePage, setPassagePage] = useState(passages[0]?.page ?? 1);

  const chosen = ranked.find((pipeline) => pipeline.pipelineId === pipelineId);
  const hit = hitIndex === null ? undefined : chosen?.hits[hitIndex];
  const page = hit?.page ?? passagePage;
  const running = ranked.filter(({ error }) => error === null);
  const finders = running.filter((pipeline) => firstFound(pipeline) !== null).length;
  const nameOf = (id: string) => {
    const pipeline = pipelines.get(id);
    return pipeline ? pipelineLabel(toPipeline(pipeline)) : id;
  };

  return (
    <div className="question-page">
      <header className="question-head">
        <Link to={`/runs/${encodeURIComponent(runId)}/results`}>Back to the results</Link>
        <h1>{detail.text}</h1>
        <p>{detail.answer}</p>
        <p className="question-count">
          Found by {finders} of {running.length} pipelines
        </p>
      </header>
      <div className="question-body">
        <section className="question-pipelines">
          <h2>Who found it</h2>
          <ul>
            {ranked.map((pipeline) => {
              const { pipelineId: id, error } = pipeline;
              const state = error !== null ? "failed" : firstFound(pipeline) ? "found" : "missed";
              return (
                <li key={id}>
                  <button
                    type="button"
                    className={`finder finder-${state}`}
                    aria-pressed={id === pipelineId}
                    onClick={() => {
                      setPipelineId(id);
                      setHitIndex(null);
                    }}
                  >
                    <i aria-hidden="true" />
                    <b>{nameOf(id)}</b>
                    <span>{verdictOn(pipeline, passages.length)}</span>
                  </button>
                </li>
              );
            })}
          </ul>
        </section>
        <section className="question-hits">
          <h2>What it retrieved</h2>
          {chosen?.error != null && <p>{chosen.error}</p>}
          <ol>
            {chosen?.hits.map((one, index) => (
              <li key={index}>
                <button
                  type="button"
                  className={one.passages.length > 0 ? "hit hit-found" : "hit"}
                  aria-pressed={index === hitIndex}
                  onClick={() => {
                    setHitIndex(index === hitIndex ? null : index);
                  }}
                >
                  <span className="hit-head">
                    <b>{index + 1}</b> {pagesOf(one)}
                    {one.passages.length > 0 && <em>has the passage</em>}
                  </span>
                  <span className="hit-text">{excerpt(one.text)}</span>
                </button>
              </li>
            ))}
          </ol>
        </section>
        <section className="question-document" aria-label="Document">
          <div className="question-pages">
            {passages.map((passage, index) => (
              <button
                key={index}
                type="button"
                aria-pressed={hit === undefined && passage.page === page}
                onClick={() => {
                  setHitIndex(null);
                  setPassagePage(passage.page);
                }}
              >
                Passage{passages.length > 1 && ` ${String(index + 1)}`}, page {passage.page}
              </button>
            ))}
          </div>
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
        </section>
      </div>
    </div>
  );
}

/** One question of a run: the passage on its page, and which pipelines found it. */
export function QuestionPage() {
  useComb("sulphur");
  const { runId = "", questionId = "" } = useParams();
  const [loaded, setLoaded] = useState<Omit<QuestionViewProps, "runId"> | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const controller = new AbortController();
    const { signal } = controller;
    Promise.all([
      getQuestion(runId, questionId, signal),
      getRunResults(runId, { metric: null, questionType: null }, signal),
    ]).then(
      ([detail, { ranking }]) => {
        const pipelines = new Map(ranking.map(({ pipeline }) => [pipeline.id, pipeline]));
        setLoaded({ detail, pipelines });
      },
      (reason: unknown) => {
        if (!signal.aborted) setError(reason instanceof Error ? reason.message : String(reason));
      },
    );
    return () => {
      controller.abort();
    };
  }, [runId, questionId]);

  return (
    <>
      <title>Question · RAG Hive</title>
      {loaded ? (
        <QuestionView runId={runId} {...loaded} />
      ) : (
        <section className="results-empty">
          {error === null ? (
            <p role="status">Loading the question</p>
          ) : (
            <>
              <h1>No such question</h1>
              <p role="alert">{error}</p>
              <Link to={`/runs/${encodeURIComponent(runId)}/results`}>Back to the results</Link>
            </>
          )}
        </section>
      )}
    </>
  );
}
