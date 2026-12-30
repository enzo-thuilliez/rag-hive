import { useEffect, useState, ViewTransition } from "react";
import { Link } from "react-router";
import { getReviews, type ReviewDocument } from "../api/reviews";
import { useComb } from "../comb/scene";
import { ProblemPanel } from "../components/ProblemPanel";
import { MiniComb } from "../components/review/MiniComb";
import { getSitting, secondsEach, timeFor } from "../components/review/pace";
import { LAST_DOCUMENT, recall } from "../components/review/preferences";
import { fetchAhead } from "../components/review/queue";

/** Where to go on: the document left off last, else one already begun, else the first. */
function whereToResume(documents: readonly ReviewDocument[]): ReviewDocument | undefined {
  const left = documents.filter(({ undecided }) => undecided > 0);
  const last = recall(LAST_DOCUMENT);
  return (
    left.find(({ id }) => id === last) ??
    left.find(({ accepted, rejected }) => accepted + rejected > 0) ??
    left[0]
  );
}

/** What the runs of a document are scored on now. */
function usedByRuns({ accepted }: ReviewDocument): string {
  if (accepted === 0) return "Its runs use questions written by the LLM.";
  return accepted === 1
    ? "Its runs use only the question you accepted."
    : `Its runs use only the ${String(accepted)} questions you accepted.`;
}

/** The documents with questions to review, and how far each one is. */
export function ReviewListPage() {
  const [documents, setDocuments] = useState<ReviewDocument[] | null>(null);
  const [error, setError] = useState<unknown>(null);
  const [tries, setTries] = useState(0);
  const [seconds] = useState(() => secondsEach(getSitting()));

  useEffect(() => {
    const controller = new AbortController();
    getReviews(controller.signal).then(
      (found) => {
        if (controller.signal.aborted) return;
        setDocuments(found);
        for (const { id } of found) fetchAhead(id, controller.signal);
      },
      (reason: unknown) => {
        if (!controller.signal.aborted) setError(reason);
      },
    );
    return () => {
      controller.abort();
    };
  }, [tries]);

  const sum = (of: (document: ReviewDocument) => number) =>
    documents?.reduce((total, one) => total + of(one), 0) ?? 0;
  const left = sum(({ undecided }) => undecided);
  const total = left + sum(({ accepted, rejected }) => accepted + rejected);
  const resume = whereToResume(documents ?? []);
  useComb("sulphur", total > 0 ? (total - left) / total : 0);

  return (
    <div className="review-list">
      <title>Review · RAG Hive</title>
      <header>
        <h1 className="stretch">Review the questions</h1>
        <p>
          An AI drafted these questions from the PDFs. You decide which ones are good enough to
          compare pipelines on. As soon as you accept one question of a document, its runs use only
          the accepted ones, however few they are.
        </p>
        {total > 0 && (
          <div className="review-resume">
            {resume ? (
              <Link className="btn" to={`/review/${encodeURIComponent(resume.id)}`}>
                {resume.accepted + resume.rejected > 0 ? "Go on reviewing" : "Start reviewing"}
              </Link>
            ) : (
              <strong>Every question is decided.</strong>
            )}
            {left > 0 && (
              <p>
                <b>
                  {left} of {total}
                </b>{" "}
                left in all
                {seconds !== null && `, ${timeFor(left, seconds)} at your pace`}
              </p>
            )}
          </div>
        )}
      </header>
      {error !== null && (
        <div className="review-back">
          <ProblemPanel
            error={error}
            onRetry={() => {
              setError(null);
              setTries(tries + 1);
            }}
          />
        </div>
      )}
      {documents === null && error === null && (
        <div className="review-rows review-wait" role="status">
          <span className="sr-only">Loading the documents</span>
          <i />
          <i />
          <i />
        </div>
      )}
      {documents?.length === 0 && (
        <p className="review-empty">There is no draft question to review.</p>
      )}
      {documents && documents.length > 0 && (
        <ul className="review-rows cascade">
          {documents.map((document) => {
            const { id, title, ready, undecided, accepted, rejected } = document;
            return (
              <li key={id}>
                <Link to={`/review/${encodeURIComponent(id)}`}>
                  <ViewTransition name={`review-${id}`} default="none" share="auto">
                    <div className="review-mini">
                      <MiniComb {...document} />
                    </div>
                  </ViewTransition>
                  <div>
                    <h2>{title}</h2>
                    <p>
                      <b>{undecided === 0 ? "Done" : `${String(undecided)} to review`}</b>
                      <span>
                        {accepted} accepted, {rejected} rejected
                      </span>
                      {id === resume?.id && accepted + rejected > 0 && <em>Go on here</em>}
                    </p>
                    <p>{usedByRuns(document)}</p>
                    {!ready && (
                      <p className="review-missing">
                        The PDF is not downloaded: run make corpus. Nothing can be accepted without
                        it.
                      </p>
                    )}
                  </div>
                </Link>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
