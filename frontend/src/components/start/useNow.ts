import { useEffect, useState } from "react";

const EVERY_MS = 30_000;

/** The current time in epoch milliseconds, refreshed often enough to count minutes. */
export function useNow(): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const timer = window.setInterval(() => {
      setNow(Date.now());
    }, EVERY_MS);
    return () => {
      window.clearInterval(timer);
    };
  }, []);
  return now;
}
