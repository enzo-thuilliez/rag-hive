import { useCallback, useEffect, useRef, useState, ViewTransition } from "react";
import { Link, useParams } from "react-router";
import type { Decision, ReviewQuestions } from "../api/reviews";
import { useComb } from "../comb/scene";
import { ProblemPanel } from "../components/ProblemPanel";
import { QuestionForm } from "../components/QuestionForm";
import { Deck } from "../components/review/Deck";
import { keepDraft, readDraft } from "../components/review/draft";
import { Evidence } from "../components/review/Evidence";
import { Finished } from "../components/review/Finished";
import { Guide, Help } from "../components/review/Guide";
import { secondsEach, timeFor, type Timed } from "../components/review/pace";
import { GUIDE, LAST_DOCUMENT, recall, remember } from "../components/review/preferences";
import { QuestionCard } from "../components/review/QuestionCard";
import { QuestionComb } from "../components/review/QuestionComb";
import { fetchedAhead, loadQuestions } from "../components/review/queue";
import { DecisionBar, EditBar } from "../components/review/ReviewBar";
import { useChecks } from "../components/review/useChecks";
import { nextUndecided, useReview, type Unsaved } from "../components/review/useReview";
import { useShortcuts } from "../components/review/useShortcuts";

const FORM_ID = "review-form";

/** What this sitting has done, and the time left at its own pace. */
function Pace({ sitting, left }: { sitting: readonly Timed[]; left: number }) {
  if (sitting.length === 0) return null;
  const seconds = secondsEach(sitting);
  return (
    <p className="review-pace">
      <b>{sitting.length}</b> decided in this sitting
      {seconds !== null && `, about ${String(Math.max(1, Math.round(seconds)))} s each`}
      {seconds !== null && left > 0 && `. Time left here: ${timeFor(left, seconds)}`}
    </p>
  );
}

interface UnsavedNoteProps {
  unsaved: readonly Unsaved[];
  onRetry: () => void;
  onDrop: () => void;
}

/** The decisions that weren't saved, and why. */
function UnsavedNote({ unsaved, onRetry, onDrop }: UnsavedNoteProps) {
  const last = unsaved.at(-1);
  if (!last) return null;
  return (
    <section className="review-unsaved">
      <h2>
        {unsaved.length === 1
          ? "This decision wasn't saved"
          : `These ${String(unsaved.length)} decisions weren't saved`}
      </h2>
      <ul>
        {unsaved.map(({ question }) => (
          <li key={question.id}>
            <b>{question.decision === "undecided" ? "back to review" : question.decision}</b>{" "}
            {question.question}
          </li>
        ))}
      </ul>
      <p>In the comb, they are back as they were before.</p>
      <ProblemPanel error={last.error}>
        <button type="button" className="btn" onClick={onRetry}>
          Send again
        </button>
        <button type="button" className="text-button" onClick={onDrop}>
          Forget them, I will decide again
        </button>
      </ProblemPanel>
    </section>
  );
}

/** Review of one document's questions, one at a time. */
function Review(loaded: ReviewQuestions) {
  const { documentId, title } = loaded;
  const review = useReview(loaded);
  const { questions, position, said, gone, back } = review;
  const question = questions[position];
  const count = (wanted: Decision) =>
    questions.filter(({ decision }) => decision === wanted).length;
  const left = count("undecided");
  useComb("night", (questions.length - left) / questions.length);

  // The two questions that come next are prepared while this one is read.
  const following = question && nextUndecided(questions, position);
  const next = following?.id === question?.id ? undefined : following;
  const afterNext = next && nextUndecided(questions, questions.indexOf(next));
  const { checkOf, askAgain } = useChecks(
    documentId,
    [question, next, afterNext].filter((one) => one !== undefined),
  );
  const checked = question ? checkOf(question) : null;
  const canAccept = checked?.error === null;

  const [editing, setEditing] = useState<"question" | "passage" | null>(null);
  const [dirty, setDirty] = useState(false);
  const [leaving, setLeaving] = useState(false);
  const [help, setHelp] = useState(false);
  const [guide, setGuide] = useState(() => recall(GUIDE) !== "hidden");
  const body = useRef<HTMLDivElement>(null);
  const opened = useRef(true);
  const editButton = useRef<HTMLButtonElement>(null);
  const hasDraft = question && !editing && readDraft(documentId, question) !== null;

  useEffect(() => {
    remember(LAST_DOCUMENT, documentId);
  }, [documentId]);

  // Each question starts at its own top, wherever the last one was left.
  useEffect(() => {
    const element = body.current;
    if (!element) return;
    element.scrollTop = 0;
    // A narrow window shows the comb first, then has room for the question only.
    const narrow = !opened.current && window.innerWidth < 1000;
    opened.current = false;
    if (narrow || element.getBoundingClientRect().top < 0) element.scrollIntoView();
  }, [question?.id, editing]);

  const go = (id: string | undefined) => {
    setEditing(null);
    setLeaving(false);
    review.show(id);
  };
  const skip = () => {
    if (next) go(next.id);
  };
  const step = (by: number) => {
    const to = questions[position + by];
    if (question && to) go(to.id);
  };
  const closeForm = () => {
    if (question) keepDraft(documentId, question.id, null);
    setEditing(null);
    setDirty(false);
    setLeaving(false);
    // Once the buttons are back.
    window.setTimeout(() => editButton.current?.focus({ preventScroll: true }));
  };
  const cancel = () => {
    if (dirty && !leaving) setLeaving(true);
    else closeForm();
  };
  const accept = () => {
    review.decide("accepted");
  };
  const reject = () => {
    review.decide("rejected");
  };
  const edit = () => {
    setEditing("question");
  };
  const openHelp = () => {
    setHelp(true);
  };
  const showGuide = (shown: boolean) => {
    remember(GUIDE, shown ? "shown" : "hidden");
    setGuide(shown);
  };
  const onDirty = useCallback((is: boolean) => {
    setDirty(is);
    if (!is) setLeaving(false);
  }, []);

  useShortcuts(
    {
      "?": openHelp,
      u: review.undo,
      ...(question && {
        a: canAccept ? accept : undefined,
        r: reject,
        e: edit,
        s: skip,
        arrowright: () => {
          step(1);
        },
        arrowleft: () => {
          step(-1);
        },
      }),
    },
    editing && {
      leave: cancel,
      submit: () => {
        const form = document.getElementById(FORM_ID);
        if (form instanceof HTMLFormElement) form.requestSubmit();
      },
    },
  );

  const unsaved = (
    <UnsavedNote unsaved={review.unsaved} onRetry={review.retry} onDrop={review.dropUnsaved} />
  );
  return (
    <div className="review-page">
      <header className="review-head">
        <div className="review-where">
          <Link to="/review">All documents</Link>
          <p>{title}</p>
          <p className="review-count">
            {left} to review, {count("accepted")} accepted, {count("rejected")} rejected
          </p>
          <Pace sitting={review.sitting} left={left} />
        </div>
        <ViewTransition name={`review-${documentId}`} default="none" share="auto">
          <div className="review-comb">
            <QuestionComb questions={questions} currentId={question?.id} onPick={go} />
          </div>
        </ViewTransition>
      </header>
      <div className="review-body" ref={body}>
        {question && checked ? (
          <>
            <section className="review-question" aria-label="Question">
              {unsaved}
              {editing ? (
                <QuestionForm
                  key={question.id}
                  documentId={documentId}
                  id={FORM_ID}
                  question={question}
                  onPassage={editing === "passage"}
                  onDirty={onDirty}
                  onSave={async (edited, accepting) => {
                    const failure = await review.edit(
                      accepting ? { ...edited, decision: "accepted" } : edited,
                    );
                    if (!failure) closeForm();
                    return failure;
                  }}
                />
              ) : (
                <>
                  {hasDraft && (
                    <p className="review-draft">
                      You left changes to this question unsaved.{" "}
                      <button type="button" className="text-button" onClick={edit}>
                        Go on editing
                      </button>
                    </p>
                  )}
                  <Deck
                    current={question}
                    next={next}
                    gone={gone}
                    from={back?.id === question.id ? back.side : null}
                    canAccept={canAccept}
                    onSwipe={(side) => {
                      // The same way as before changes nothing: only the buttons take back.
                      const decision = side === "right" ? "accepted" : "rejected";
                      if (question.decision === decision) skip();
                      else review.decide(decision);
                    }}
                  >
                    {(one) => (
                      <QuestionCard
                        question={one}
                        number={questions.findIndex(({ id }) => id === one.id) + 1}
                        total={questions.length}
                        check={checkOf(one).check}
                        onFix={() => {
                          setEditing("passage");
                        }}
                      />
                    )}
                  </Deck>
                  {guide && (
                    <Guide
                      question={question}
                      onHide={() => {
                        showGuide(false);
                      }}
                    />
                  )}
                </>
              )}
            </section>
            <section className="review-evidence" aria-label="Document">
              <Evidence
                documentId={documentId}
                question={question}
                checked={checked}
                onRetry={() => {
                  askAgain(question);
                }}
              />
            </section>
          </>
        ) : left > 0 ? (
          <section className="review-back">
            {unsaved}
            <h1>
              {left === 1 ? "1 question is" : `${String(left)} questions are`} still to review
            </h1>
            <button
              type="button"
              className="btn btn-honey"
              onClick={() => {
                go(nextUndecided(questions, -1)?.id);
              }}
            >
              Go on
            </button>
          </section>
        ) : (
          <Finished documentId={documentId} questions={questions} celebrate={review.finishedNow} />
        )}
      </div>
      <div className="review-bar">
        <i
          className="bar-honey"
          style={{ transform: `scaleX(${String((questions.length - left) / questions.length)})` }}
        />
        <p role="status">
          {said}
          {said !== "" && question && <span className="sr-only"> Now: {question.question}</span>}
        </p>
        {editing && question ? (
          <EditBar
            form={FORM_ID}
            leaving={leaving}
            canAccept={question.decision !== "accepted"}
            onCancel={cancel}
            onStay={() => {
              setLeaving(false);
            }}
          />
        ) : (
          <DecisionBar
            question={question}
            canUndo={review.canUndo}
            canSkip={next !== undefined}
            canAccept={canAccept}
            editButton={editButton}
            onUndo={review.undo}
            onEdit={edit}
            onSkip={skip}
            onHelp={openHelp}
            onReject={reject}
            onAccept={accept}
          />
        )}
      </div>
      {help && (
        <Help
          question={question}
          guideShown={guide}
          onShowGuide={() => {
            showGuide(true);
          }}
          onClose={() => {
            setHelp(false);
          }}
        />
      )}
    </div>
  );
}

/** The shape of the page while its questions come. */
function Skeleton() {
  return (
    <div className="review-page review-wait" role="status">
      <span className="sr-only">Loading the questions</span>
      <div className="review-head" />
      <div className="review-body">
        <div className="review-question">
          <i />
        </div>
        <div className="review-evidence" />
      </div>
    </div>
  );
}

/** The questions of one document, asked for again until they come. */
function Loader({ documentId }: { documentId: string }) {
  const [loaded, setLoaded] = useState(() => fetchedAhead(documentId));
  const [error, setError] = useState<unknown>(null);
  const [tries, setTries] = useState(0);
  const ready = loaded !== null;
  useComb("night");

  useEffect(() => {
    if (ready) return;
    const controller = new AbortController();
    loadQuestions(documentId, controller.signal).then(
      (questions) => {
        if (!controller.signal.aborted) setLoaded(questions);
      },
      (reason: unknown) => {
        if (!controller.signal.aborted) setError(reason);
      },
    );
    return () => {
      controller.abort();
    };
  }, [documentId, ready, tries]);

  if (loaded && loaded.questions.length > 0) return <Review {...loaded} />;
  if (error !== null)
    return (
      <section className="review-back">
        <ProblemPanel
          level={1}
          error={error}
          onRetry={() => {
            setError(null);
            setTries(tries + 1);
          }}
        >
          <Link to="/review">All documents</Link>
        </ProblemPanel>
      </section>
    );
  if (!loaded) return <Skeleton />;
  return (
    <section className="review-back">
      <h1>Nothing to review</h1>
      <p>This document has no question yet.</p>
      <Link className="btn btn-honey" to="/review">
        All documents
      </Link>
    </section>
  );
}

/** The draft questions of one document, next to the PDF page each one comes from. */
export function ReviewPage() {
  const { documentId = "" } = useParams();
  return (
    <>
      <title>Review · RAG Hive</title>
      <Loader key={documentId} documentId={documentId} />
    </>
  );
}
