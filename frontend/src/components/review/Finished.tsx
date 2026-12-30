import { useEffect, useRef, useState, type CSSProperties } from "react";
import { Link } from "react-router";
import { getReviews, type ReviewDocument, type ReviewQuestion } from "../../api/reviews";
import { ripple } from "../../comb/scene";
import { Bee } from "../Bee";
import { CopyCommand } from "../CopyCommand";

const SWARM = 18;

interface FinishedProps {
  documentId: string;
  questions: readonly ReviewQuestion[];
  /** Whether the last decision was made just now, and not on another day. */
  celebrate: boolean;
}

/** Every question of a document is decided: what that changes, and what to do next. */
export function Finished({ documentId, questions, celebrate }: FinishedProps) {
  const heading = useRef<HTMLHeadingElement>(null);
  const [next, setNext] = useState<ReviewDocument | null>(null);
  const [allDone, setAllDone] = useState(false);
  const accepted = questions.filter(({ decision }) => decision === "accepted").length;
  const rejected = questions.length - accepted;

  useEffect(() => {
    if (!celebrate) return;
    // The buttons are gone, and the focus with them.
    heading.current?.focus();
    const timers = [0, 380, 760].map((delay, index) =>
      window.setTimeout(() => {
        ripple(window.innerWidth * (0.5 + (index - 1) * 0.28), window.innerHeight * 0.55);
      }, delay),
    );
    return () => {
      timers.forEach((timer) => {
        window.clearTimeout(timer);
      });
    };
  }, [celebrate]);

  useEffect(() => {
    const controller = new AbortController();
    getReviews(controller.signal).then(
      (documents) => {
        const left = documents.filter(({ id, undecided }) => id !== documentId && undecided > 0);
        setNext(left[0] ?? null);
        setAllDone(left.length === 0);
      },
      // The link to the list is always there.
      () => undefined,
    );
    return () => {
      controller.abort();
    };
  }, [documentId]);

  return (
    <section className="finished">
      {celebrate && (
        <div className="finish-swarm" aria-hidden="true">
          {Array.from({ length: SWARM }, (_, index) => (
            <span key={index} style={{ "--i": index } as CSSProperties}>
              <Bee />
            </span>
          ))}
        </div>
      )}
      <h1 className="stretch" ref={heading} tabIndex={-1}>
        {questions.length === 1
          ? "The only question is decided"
          : `All ${String(questions.length)} questions are decided`}
      </h1>
      <p className="finished-counts">
        <b>{accepted}</b> accepted <b>{rejected}</b> rejected
      </p>
      <ol className="cascade">
        <li>
          <h2>{accepted > 0 ? "Runs now use your questions" : "Runs don't change"}</h2>
          <p>
            {accepted > 0
              ? `Runs on this document are scored on the ${accepted === 1 ? "one question" : `${String(accepted)} questions`} you accepted, and nothing else.`
              : "You accepted none, so the LLM still writes the questions of each run on this document."}
          </p>
        </li>
        <li>
          <h2>Commit your decisions</h2>
          <p>They are files in data/golden. Commit them on a branch so that they are kept.</p>
          <CopyCommand
            command={`git add data/golden && git commit -m "feat(eval): review ${documentId}"`}
          />
        </li>
        <li>
          <h2>{next ? "Take the next document" : allDone ? "That was the last one" : "Go on"}</h2>
          {next && (
            <>
              <p>
                {next.title}: {next.undecided} to review.
              </p>
              <Link className="btn btn-honey" to={`/review/${encodeURIComponent(next.id)}`}>
                Review the next document
              </Link>
            </>
          )}
          {allDone && <p>Every document&apos;s questions are decided.</p>}
          <Link className="finished-all" to="/review">
            See every document
          </Link>
        </li>
      </ol>
      <p className="finished-change">Changed your mind? Pick any cell of the comb above.</p>
    </section>
  );
}
