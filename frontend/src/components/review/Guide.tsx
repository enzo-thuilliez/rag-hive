import { useEffect, useRef } from "react";
import type { ReviewQuestion } from "../../api/reviews";
import { whatToCheck } from "./advice";

/** The keys of the review page, and what each one does. */
const SHORTCUTS: readonly (readonly [string, string])[] = [
  ["A", "Accept, then go to the next question"],
  ["R", "Reject, then go to the next question"],
  ["E", "Edit the question"],
  ["U", "Undo the last change"],
  ["S", "Skip to the next question to review"],
  ["← →", "Previous or next question"],
  ["Ctrl Enter", "Save an edit"],
  ["Esc", "Leave an edit"],
  ["?", "Show this help"],
];

function Checklist({ question }: { question: ReviewQuestion }) {
  return (
    <ol>
      {whatToCheck(question).map(({ title, text }) => (
        <li key={title}>
          <strong>{title}.</strong> {text}
        </li>
      ))}
    </ol>
  );
}

/** What makes a question good, next to the question. */
export function Guide({ question, onHide }: { question: ReviewQuestion; onHide: () => void }) {
  return (
    <aside className="guide" aria-labelledby="guide-title">
      <h2 id="guide-title">Accept it if</h2>
      <Checklist question={question} />
      <p>Otherwise edit it, or reject it.</p>
      <button type="button" className="text-button" onClick={onHide}>
        Hide this
      </button>
    </aside>
  );
}

interface HelpProps {
  question: ReviewQuestion | undefined;
  guideShown: boolean;
  onShowGuide: () => void;
  onClose: () => void;
}

/** The shortcuts, and the guide for who has hidden it. */
export function Help({ question, guideShown, onShowGuide, onClose }: HelpProps) {
  const dialog = useRef<HTMLDialogElement>(null);
  const title = useRef<HTMLHeadingElement>(null);
  useEffect(() => {
    dialog.current?.showModal();
    // Start from the top, not from the button at the end.
    title.current?.focus();
  }, []);
  return (
    <dialog
      ref={dialog}
      className="help"
      aria-labelledby="help-title"
      onClose={onClose}
      onClick={(event) => {
        // The dialog itself is only hit on its backdrop.
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <div>
        <h2 id="help-title" ref={title} tabIndex={-1}>
          Review faster
        </h2>
        <dl>
          {SHORTCUTS.map(([keys, does]) => (
            <div key={keys}>
              <dt>
                <kbd>{keys}</kbd>
              </dt>
              <dd>{does}</dd>
            </div>
          ))}
        </dl>
        <p>On a touch screen, swipe the card right to accept it, left to reject it.</p>
        {question && (
          <>
            <h3>Accept a question if</h3>
            <Checklist question={question} />
          </>
        )}
        <div className="help-ways">
          <button type="button" className="btn btn-honey" onClick={onClose}>
            Close
          </button>
          {question && !guideShown && (
            <button
              type="button"
              className="text-button"
              onClick={() => {
                onShowGuide();
                onClose();
              }}
            >
              Keep the list on the page
            </button>
          )}
        </div>
      </div>
    </dialog>
  );
}
