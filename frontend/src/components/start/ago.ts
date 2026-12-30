/** How long ago something happened, as people say it. */

const UNITS = [
  ["year", 31_536_000],
  ["month", 2_592_000],
  ["week", 604_800],
  ["day", 86_400],
  ["hour", 3600],
  ["minute", 60],
] as const;

const FORMAT = new Intl.RelativeTimeFormat("en", { numeric: "auto" });

/** `3 hours ago`, `yesterday`, `just now`. Both times are epoch milliseconds. */
export function ago(then: number, now: number): string {
  const seconds = Math.max(0, now - then) / 1000;
  for (const [unit, size] of UNITS)
    if (seconds >= size) return FORMAT.format(-Math.floor(seconds / size), unit);
  return "just now";
}
