import { useEffect } from "react";
import { getRuns, type RunItem } from "../../api/runs";
import { useLoad, type Loaded } from "./useLoad";

const EVERY_MS = 4000;

/** The runs of the backend, latest first. Asks again only while one is going on. */
export function useRunList(): Loaded<RunItem[]> {
  const runs = useLoad(getRuns);
  const { data, reload } = runs;
  const running = data?.some(({ status }) => status === "running") ?? false;
  useEffect(() => {
    if (!running) return;
    const timer = window.setInterval(reload, EVERY_MS);
    return () => {
      window.clearInterval(timer);
    };
  }, [running, reload]);
  return runs;
}
