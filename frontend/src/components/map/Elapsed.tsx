import { useElapsed } from "../../hooks/useElapsed";
import { duration } from "../../lib/duration";

/** Which time a run goes by: the clock on the wall, or its own events when it is replayed. */
export type RunClock = "wall" | "events";

interface ElapsedProps {
  since: number;
  /** When it ended, or null while it goes on. */
  until: number | null;
  /** Time of the latest event, for runs that go by their events. */
  lastAt: number | null;
  clock: RunClock;
}

/** Time spent, counting while it goes on. It ticks alone, without rendering what is around it. */
export function Elapsed({ since, until, lastAt, clock }: ElapsedProps) {
  const seconds = useElapsed(since, until ?? (clock === "events" ? lastAt : null));
  return <time className="elapsed">{seconds < 1 ? "under 1 s" : duration(seconds)}</time>;
}
