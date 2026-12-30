/** The toasts on screen. Call `toast` from anywhere; `Toaster` draws them. */

/** What a toast is about. `busy` stays until it is updated or dismissed. */
export type ToastKind = "done" | "info" | "busy" | "failed";

/** What to say, and what can be done about it. */
export interface ToastContent {
  kind: ToastKind;
  title: string;
  text?: string;
  /** Leads to a page, or runs something. */
  action?: { label: string; to: string } | { label: string; run: () => void };
}

/** A toast on screen. */
export interface Toast extends ToastContent {
  id: string;
  /** Milliseconds before it leaves, `null` when it stays. */
  life: number | null;
}

/** Most toasts on screen at once; the oldest leaves first, failures last. */
export const MOST = 3;

const LIFE: Record<ToastKind, number | null> = { done: 5000, info: 6000, busy: null, failed: null };

let toasts: readonly Toast[] = [];
let count = 0;
const listeners = new Set<() => void>();

function set(next: readonly Toast[]): void {
  toasts = next;
  for (const listener of listeners) listener();
}

/** Show a toast, or replace the one with the same `id`. Returns its id. */
export function toast(content: ToastContent, id?: string): string {
  count += 1;
  const key = id ?? `toast-${String(count)}`;
  // Something to act on needs time to be reached.
  const life = LIFE[content.kind];
  const added = { ...content, id: key, life: life !== null && content.action ? 9000 : life };
  if (toasts.some((one) => one.id === key)) {
    set(toasts.map((one) => (one.id === key ? added : one)));
    return key;
  }
  const next = [...toasts, added];
  if (next.length > MOST) {
    const leaving = next.find(({ kind }) => kind !== "failed") ?? next[0];
    set(next.filter((one) => one !== leaving));
  } else set(next);
  return key;
}

/** Take a toast away. */
export function dismiss(id: string): void {
  if (toasts.some((one) => one.id === id)) set(toasts.filter((one) => one.id !== id));
}

/** The toasts on screen, oldest first. */
export function getToasts(): readonly Toast[] {
  return toasts;
}

/** Call `listener` after each change. Returns the function that stops it. */
export function watchToasts(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}
