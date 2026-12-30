import { useEffect, useState } from "react";

/** Whole seconds since `since` (epoch milliseconds), live. Stops counting at `until`. */
export function useElapsed(since: number, until: number | null = null): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (until !== null) return;
    const timer = window.setInterval(() => {
      setNow(Date.now());
    }, 1000);
    return () => {
      window.clearInterval(timer);
    };
  }, [until]);
  return Math.max(0, Math.floor(((until ?? now) - since) / 1000));
}
