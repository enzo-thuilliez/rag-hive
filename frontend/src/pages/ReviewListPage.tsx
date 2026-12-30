import { useEffect, useState } from "react";
import { Link } from "react-router";
import { getReviews, type ReviewDocument } from "../api/reviews";
import { useComb } from "../comb/scene";

/** The documents with questions to review, and how far each one is. */
export function ReviewListPage() {
  useComb("sulphur");
  const [documents, setDocuments] = useState<ReviewDocument[] | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const controller = new AbortController();
    getReviews(controller.signal).then(setDocuments, (reason: unknown) => {
      if (!controller.signal.aborted)
        setError(reason instanceof Error ? reason.message : String(reason));
    });
    return () => {
      controller.abort();
    };
  }, []);

  return (
    <div className="review-list">
      <title>Review · RAG Hive</title>
      <header>
        <h1>Review the questions</h1>
        <p>
          Benchmarks only use the questions you accept. The others stay out of every run and score.
        </p>
      </header>
      {error !== null && <p role="alert">{error}</p>}
      {documents === null && error === null && <p role="status">Loading the documents</p>}
      {documents?.length === 0 && <p>There is no draft question to review.</p>}
      <ul>
        {documents?.map(({ id, title, ready, undecided, accepted, rejected }) => (
          <li key={id}>
            <Link to={`/review/${encodeURIComponent(id)}`}>
              <span>{title}</span>
              <b>{undecided === 0 ? "Done" : `${String(undecided)} to review`}</b>
              <small>
                {accepted} accepted, {rejected} rejected
                {!ready && ". The PDF is not downloaded: run make corpus"}
              </small>
            </Link>
          </li>
        ))}
      </ul>
    </div>
  );
}
