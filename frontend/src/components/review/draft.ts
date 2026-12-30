/** Edits that aren't saved yet, kept for this tab so that leaving a question loses nothing. */
import type { ReviewQuestion } from "../../api/reviews";

const keyOf = (documentId: string, id: string) => `review-draft ${documentId} ${id}`;

/** The unsaved edit of a question, or `null`. */
export function readDraft(documentId: string, { id }: ReviewQuestion): ReviewQuestion | null {
  try {
    const kept = sessionStorage.getItem(keyOf(documentId, id));
    return kept === null ? null : (JSON.parse(kept) as ReviewQuestion);
  } catch {
    return null;
  }
}

/** Keep an unsaved edit, or forget it with `null`. */
export function keepDraft(documentId: string, id: string, edited: ReviewQuestion | null): void {
  try {
    if (edited === null) sessionStorage.removeItem(keyOf(documentId, id));
    else sessionStorage.setItem(keyOf(documentId, id), JSON.stringify(edited));
  } catch {
    // Without storage the form still works, it only forgets.
  }
}
