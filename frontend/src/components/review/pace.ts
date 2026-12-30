/** How fast the person decides, measured since the app was opened. */

/** Decisions needed before a pace means anything. */
export const ENOUGH = 5;

/** Longer than this on one question is a break, not reading. */
const BREAK_SECONDS = 300;

/** A decision made in this sitting. */
export interface Timed {
  id: string;
  /** Time spent on the question. */
  seconds: number;
}

/** The decisions of this sitting, over every document. */
let sitting: readonly Timed[] = [];

/** The decisions of this sitting. */
export function getSitting(): readonly Timed[] {
  return sitting;
}

/** Replace the decisions of this sitting. */
export function setSitting(next: readonly Timed[]): void {
  sitting = next;
}

/** Usual seconds per question, or `null` before there are enough decisions to tell. */
export function secondsEach(decisions: readonly Timed[]): number | null {
  const times = decisions
    .map(({ seconds }) => seconds)
    .filter((seconds) => seconds <= BREAK_SECONDS)
    .sort((a, b) => a - b);
  if (times.length < ENOUGH) return null;
  const middle = Math.floor(times.length / 2);
  const high = times[middle] ?? 0;
  return times.length % 2 === 1 ? high : ((times[middle - 1] ?? high) + high) / 2;
}

/** The time `count` questions take at that pace, in words. */
export function timeFor(count: number, seconds: number): string {
  const minutes = Math.round((count * seconds) / 60);
  if (minutes < 1) return "less than a minute";
  if (minutes < 60) return `about ${String(minutes)} min`;
  const rest = String(minutes % 60).padStart(2, "0");
  return `about ${String(Math.floor(minutes / 60))} h ${rest} min`;
}
