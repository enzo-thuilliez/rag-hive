import { useEffect, useRef, useState } from "react";
import { Link, useParams } from "react-router";
import {
  checkQuestion,
  decideQuestion,
  getReviewQuestions,
  type Decision,
  type ReviewCheck,
  type ReviewQuestion,
  type ReviewQuestions,
} from "../api/reviews";
import { useComb } from "../comb/scene";
import { PdfPage } from "../components/PdfPage";
import { QuestionForm } from "../components/QuestionForm";

const FORM_ID = "review-form";

const DECIDED: Record<Decision, string> = {
  undecided: "Back to review",
  accepted: "Accepted",
  rejected: "Rejected",
};

function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

/** The first undecided question after this position, going round. Undefined when all are decided. */
function nextUndecided(questions: ReviewQuestion[], from: number): ReviewQuestion | undefined {
  return [...questions.slice(from + 1), ...questions.slice(0, from + 1)].find(
    ({ decision }) => decision === "undecided",
  );
}

interface EvidenceProps {
  documentId: string;
  question: ReviewQuestion;
  /** Null while the passages are being located. */
  check: ReviewCheck | null;
  error: string | null;
}

/** The page a question's passages are on, with the passages highlighted. */
function Evidence({ documentId, question, check, error }: EvidenceProps) {
  const [index, setIndex] = useState(0);
  const passage = question.passages[index] ?? question.passages[0];
  if (!passage)
    return (
      <p>
        There is no passage to show: the document should not answer this question. Search the PDF
        for its main words before you accept it.
      </p>
    );
  const boxes = question.passages.flatMap(({ page }, at) =>
    page === passage.page ? (check?.boxes[at] ?? []) : [],
  );
  return (
    <>
      {question.passages.length > 1 && (
        <div className="question-pages">
          {question.passages.map(({ page }, at) => (
            <button
              key={at}
              type="button"
              aria-pressed={question.passages[at] === passage}
              onClick={() => {
                setIndex(at);
              }}
            >
              Passage {at + 1}, page {page}
            </button>
          ))}
        </div>
      )}
      {error !== null ? (
        <p role="alert">{error}</p>
      ) : (
        <PdfPage documentId={documentId} page={passage.page} passages={boxes} chunk={null} />
      )}
    </>
  );
}

/** Review of one document's questions, one at a time. */
function Review({ documentId, title, questions: loaded }: ReviewQuestions) {
  const [questions, setQuestions] = useState(loaded);
  const [currentId, setCurrentId] = useState(nextUndecided(loaded, -1)?.id);
  const [editing, setEditing] = useState(false);
  const [last, setLast] = useState<{ id: string; decision: Decision } | null>(null);
  const [failure, setFailure] = useState<string | null>(null);
  const [checked, setChecked] = useState<{
    question: ReviewQuestion;
    check: ReviewCheck | null;
    error: string | null;
  } | null>(null);
  const saving = useRef(false);
  const top = useRef<HTMLDivElement>(null);

  const position = questions.findIndex(({ id }) => id === currentId);
  const question = questions[position];
  const { check, error } =
    checked?.question === question && checked ? checked : { check: null, error: null };
  const count = (wanted: Decision) =>
    questions.filter(({ decision }) => decision === wanted).length;
  const undecided = count("undecided");

  useEffect(() => {
    if (!question) return;
    const controller = new AbortController();
    checkQuestion(documentId, question.id, controller.signal).then(
      (found) => {
        setChecked({ question, check: found, error: null });
      },
      (reason: unknown) => {
        if (!controller.signal.aborted)
          setChecked({ question, check: null, error: messageOf(reason) });
      },
    );
    return () => {
      controller.abort();
    };
  }, [documentId, question]);

  const show = (id: string | undefined) => {
    setCurrentId(id);
    setEditing(false);
    setFailure(null);
    // Each question starts at its own top, wherever the last one was left.
    top.current?.scrollIntoView();
  };

  const save = async (edited: ReviewQuestion, decision: Decision) => {
    if (saving.current) return;
    saving.current = true;
    setFailure(null);
    try {
      const saved = await decideQuestion(documentId, { ...edited, decision });
      const updated = questions.map((one) => (one.id === saved.id ? saved : one));
      setQuestions(updated);
      if (editing || decision === "undecided") {
        show(saved.id);
        setLast(null);
      } else {
        const at = updated.findIndex(({ id }) => id === saved.id);
        show(nextUndecided(updated, at)?.id);
        setLast({ id: saved.id, decision });
      }
    } catch (reason) {
      setFailure(messageOf(reason));
    } finally {
      saving.current = false;
    }
  };

  const decide = (decision: Decision) => {
    if (question) void save(question, question.decision === decision ? "undecided" : decision);
  };
  const decidedLast = questions.find(({ id }) => id === last?.id);

  return (
    <div className="review-page" ref={top}>
      <header className="review-head">
        <Link to="/review">All documents</Link>
        <p>{title}</p>
        <p className="review-count">
          {undecided} to review, {count("accepted")} accepted, {count("rejected")} rejected
        </p>
      </header>
      {question ? (
        <div className="review-body">
          <section className="review-question">
            {editing ? (
              <QuestionForm
                key={question.id}
                id={FORM_ID}
                question={question}
                onSave={(edited) => {
                  void save(edited, question.decision);
                }}
              />
            ) : (
              <>
                <p className="review-kind">
                  {question.type.replace("_", "-")}, {question.difficulty}
                  {question.decision !== "undecided" && <b>{DECIDED[question.decision]}</b>}
                </p>
                <h1>{question.question}</h1>
                <p className="review-answer">{question.answer}</p>
                {question.passages.map(({ page, text }, index) => (
                  <blockquote key={index}>
                    {text.replace(/\s+/g, " ")}
                    <cite>Page {page}</cite>
                  </blockquote>
                ))}
                {check !== null && check.problems.length > 0 && (
                  <div className="review-problems">
                    <h2>Check this</h2>
                    <ul>
                      {check.problems.map((problem, index) => (
                        <li key={index}>{problem}</li>
                      ))}
                    </ul>
                  </div>
                )}
              </>
            )}
          </section>
          <section className="review-evidence" aria-label="Document">
            <Evidence
              key={question.id}
              documentId={documentId}
              question={question}
              check={check}
              error={error}
            />
          </section>
        </div>
      ) : (
        <section className="review-done">
          <h1>All {questions.length} questions are decided</h1>
          <p>
            {count("accepted")} accepted questions are ready for benchmarks. Pick a cell below to
            change your mind.
          </p>
          <Link to="/review">Choose another document</Link>
        </section>
      )}
      <section className="review-comb" aria-labelledby="review-comb-title">
        <h2 id="review-comb-title">Every question</h2>
        <ul>
          {questions.map(({ id, question: text, decision }, index) => (
            <li key={id}>
              <button
                type="button"
                className={`review-cell review-${decision}`}
                aria-current={id === currentId || undefined}
                aria-label={`Question ${String(index + 1)}, ${decision}: ${text}`}
                title={text}
                onClick={() => {
                  show(id);
                }}
              >
                {index + 1}
              </button>
            </li>
          ))}
        </ul>
        <p className="review-legend">
          <i className="review-accepted" /> accepted <i className="review-rejected" /> rejected{" "}
          <i className="review-undecided" /> to review
        </p>
      </section>
      <div className="review-bar">
        <p role="status">
          {decidedLast && last && (
            <>
              {DECIDED[last.decision]}.{" "}
              <button
                type="button"
                className="text-button"
                onClick={() => {
                  void save(decidedLast, "undecided");
                }}
              >
                Undo
              </button>
            </>
          )}
        </p>
        {failure !== null && <p role="alert">{failure}</p>}
        {question && editing && (
          <div>
            <button type="submit" form={FORM_ID} className="review-accept">
              Save
            </button>
            <button
              type="button"
              onClick={() => {
                show(question.id);
              }}
            >
              Cancel
            </button>
          </div>
        )}
        {question && !editing && (
          <div>
            <button
              type="button"
              className="review-accept"
              aria-pressed={question.decision === "accepted"}
              disabled={error !== null}
              onClick={() => {
                decide("accepted");
              }}
            >
              Accept
            </button>
            <button
              type="button"
              aria-pressed={question.decision === "rejected"}
              onClick={() => {
                decide("rejected");
              }}
            >
              Reject
            </button>
            <button
              type="button"
              onClick={() => {
                setEditing(true);
                setLast(null);
              }}
            >
              Edit
            </button>
            <button
              type="button"
              onClick={() => {
                show(nextUndecided(questions, position)?.id ?? question.id);
              }}
            >
              Skip
            </button>
          </div>
        )}
      </div>
    </div>
  );
}

/** The draft questions of one document, next to the PDF page each one comes from. */
export function ReviewPage() {
  useComb("sulphur");
  const { documentId = "" } = useParams();
  const [loaded, setLoaded] = useState<ReviewQuestions | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const controller = new AbortController();
    getReviewQuestions(documentId, controller.signal).then(setLoaded, (reason: unknown) => {
      if (!controller.signal.aborted) setError(messageOf(reason));
    });
    return () => {
      controller.abort();
    };
  }, [documentId]);

  if (loaded && loaded.questions.length > 0)
    return (
      <>
        <title>Review · RAG Hive</title>
        <Review key={loaded.documentId} {...loaded} />
      </>
    );
  return (
    <section className="results-empty">
      <title>Review · RAG Hive</title>
      {loaded === null && error === null ? (
        <p role="status">Loading the questions</p>
      ) : (
        <>
          <h1>Nothing to review</h1>
          {error !== null ? <p role="alert">{error}</p> : <p>This document has no question yet.</p>}
          <Link to="/review">All documents</Link>
        </>
      )}
    </section>
  );
}
