/** What the review pages remember in this browser. */

/** Whether the guide is on the page: `shown` or `hidden`. */
export const GUIDE = "review-guide";
/** Id of the document opened last. */
export const LAST_DOCUMENT = "review-last";

/** Read what was remembered, `null` for nothing. */
export function recall(name: string): string | null {
  try {
    return localStorage.getItem(name);
  } catch {
    return null;
  }
}

/** Remember something. */
export function remember(name: string, value: string): void {
  try {
    localStorage.setItem(name, value);
  } catch {
    // Storage can be refused: the page only starts afresh next time.
  }
}
