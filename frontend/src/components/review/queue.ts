/** Saves decisions in the background, one at a time and in the order they were made. */
import {
  decideQuestion,
  getReviewQuestions,
  type ReviewQuestion,
  type ReviewQuestions,
} from "../../api/reviews";

/** The last save of each document, settled once everything before it is too. */
const tails = new Map<string, Promise<unknown>>();

/** Save a question after the ones already waiting. Rejects as `decideQuestion` does. */
export function saveInOrder(documentId: string, question: ReviewQuestion): Promise<ReviewQuestion> {
  const before = tails.get(documentId) ?? Promise.resolve();
  const save = before.then(() => decideQuestion(documentId, question));
  tails.set(
    documentId,
    save.catch(() => undefined),
  );
  return save;
}

/** How long questions fetched ahead can still be shown, in milliseconds. */
const FRESH = 60_000;
const ahead = new Map<string, { questions: ReviewQuestions; at: number }>();

/** Fetch a document's questions, once the decisions already made about them are saved. */
export async function loadQuestions(
  documentId: string,
  signal?: AbortSignal,
): Promise<ReviewQuestions> {
  await tails.get(documentId);
  return getReviewQuestions(documentId, signal);
}

/** Fetch a document's questions before its page is opened, so that it opens at once. */
export function fetchAhead(documentId: string, signal: AbortSignal): void {
  loadQuestions(documentId, signal).then(
    (questions) => {
      if (!signal.aborted) ahead.set(documentId, { questions, at: Date.now() });
    },
    // The page itself asks again, and explains what is wrong.
    () => undefined,
  );
}

/** What `fetchAhead` found, while it is fresh. */
export function fetchedAhead(documentId: string): ReviewQuestions | null {
  const found = ahead.get(documentId);
  return found && Date.now() - found.at < FRESH ? found.questions : null;
}

/** Forget what was fetched ahead: a decision makes it out of date. */
export function forgetAhead(documentId: string): void {
  ahead.delete(documentId);
}
