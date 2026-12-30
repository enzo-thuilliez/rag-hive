/** Which run the navigation leads to. */
import { useMatch } from "react-router";
import type { RunItem } from "../api/runs";
import { DEMO_RUN_ID } from "../demo/demoRun";

/** Path of a run's pages, without the last part. */
export function runPath(runId: string): string {
  return `/runs/${encodeURIComponent(runId)}`;
}

/** The run that Live map and Results lead to: on screen, else going on, else latest, else made up. */
export function useShownRun(runs: readonly RunItem[], running: RunItem | null): string {
  const opened = useMatch("/runs/:runId/*")?.params.runId;
  return opened ?? running?.runId ?? runs[0]?.runId ?? DEMO_RUN_ID;
}
