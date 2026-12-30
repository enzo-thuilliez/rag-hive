import type { RefObject } from "react";
import type { ReviewQuestion } from "../../api/reviews";

function Key({ children }: { children: string }) {
  return <kbd aria-hidden="true">{children}</kbd>;
}

interface DecisionBarProps {
  /** The question on screen, if there is one. */
  question: ReviewQuestion | undefined;
  canUndo: boolean;
  canSkip: boolean;
  canAccept: boolean;
  /** Where the focus goes back to after an edit. */
  editButton: RefObject<HTMLButtonElement | null>;
  onUndo: () => void;
  onEdit: () => void;
  onSkip: () => void;
  onHelp: () => void;
  onReject: () => void;
  onAccept: () => void;
}

/** What can be done with the question on screen. Reject and Accept are on their swipe's side. */
export function DecisionBar(props: DecisionBarProps) {
  const { question, canUndo, canSkip, canAccept, editButton } = props;
  return (
    <>
      <div className="bar-more">
        <button type="button" disabled={!canUndo} aria-keyshortcuts="U" onClick={props.onUndo}>
          Undo
          <Key>U</Key>
        </button>
        {question && (
          <>
            <button type="button" ref={editButton} aria-keyshortcuts="E" onClick={props.onEdit}>
              Edit
              <Key>E</Key>
            </button>
            <button type="button" aria-keyshortcuts="S" disabled={!canSkip} onClick={props.onSkip}>
              Skip
              <Key>S</Key>
            </button>
          </>
        )}
        <button type="button" aria-keyshortcuts="?" onClick={props.onHelp}>
          Help
          <Key>?</Key>
        </button>
      </div>
      {question && (
        <div className="bar-main">
          <button
            type="button"
            className="btn btn-line"
            aria-pressed={question.decision === "rejected"}
            aria-keyshortcuts="R"
            onClick={props.onReject}
          >
            Reject
            <Key>R</Key>
          </button>
          <button
            type="button"
            className="btn btn-honey"
            aria-pressed={question.decision === "accepted"}
            aria-keyshortcuts="A"
            disabled={!canAccept}
            onClick={props.onAccept}
          >
            Accept
            <Key>A</Key>
          </button>
        </div>
      )}
    </>
  );
}

interface EditBarProps {
  /** Id of the form the buttons submit. */
  form: string;
  /** Whether the person is asked to confirm that the changes can go. */
  leaving: boolean;
  /** Whether the question can be accepted with the edit. */
  canAccept: boolean;
  onCancel: () => void;
  onStay: () => void;
}

/** What can be done with an edit. */
export function EditBar({ form, leaving, canAccept, onCancel, onStay }: EditBarProps) {
  if (leaving)
    return (
      <div className="bar-main">
        <p role="alert">Discard your changes?</p>
        <button type="button" className="btn btn-line" onClick={onCancel}>
          Discard
          <Key>Esc</Key>
        </button>
        <button type="button" className="btn btn-honey" onClick={onStay}>
          Keep editing
        </button>
      </div>
    );
  return (
    <div className="bar-main">
      <button type="button" className="btn btn-line" onClick={onCancel}>
        Cancel
        <Key>Esc</Key>
      </button>
      <button type="submit" form={form} className="btn btn-line">
        Save
        <Key>Ctrl Enter</Key>
      </button>
      {canAccept && (
        <button type="submit" form={form} value="accept" className="btn btn-honey">
          Save and accept
        </button>
      )}
    </div>
  );
}
