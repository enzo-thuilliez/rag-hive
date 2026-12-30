import { NavLink, useLocation, useMatch } from "react-router";
import type { RunItem } from "../api/runs";
import { DEMO_RUN_ID } from "../demo/demoRun";
import { Icon, StepRing } from "./icons";
import { runPath, useShownRun } from "./shownRun";
import { stepText, type RunProgress } from "./runProgress";

interface NavProps {
  /** Latest first. */
  runs: readonly RunItem[];
  /** The run going on, if any. */
  running: RunItem | null;
  /** How far that one is, once known. */
  progress: RunProgress | null;
}

/** Main navigation. The two run pages sit in a frame that names the run they lead to. */
export function Nav({ runs, running, progress }: NavProps) {
  const { search } = useLocation();
  const opened = useMatch("/runs/:runId/*") !== null;
  const shown = useShownRun(runs, running);
  const run = runPath(shown);
  const demo = shown === DEMO_RUN_ID;
  const live = running?.runId === shown;
  const kept = demo ? search : "";
  const step = progress ? stepText(progress) : "Running";
  const caption = demo
    ? "Simulated run"
    : live
      ? step
      : opened
        ? (runs.find(({ runId }) => runId === shown)?.documentId ?? "This run")
        : "Latest run";

  return (
    <nav aria-label="Main">
      <NavLink to={{ pathname: "/", search }} end>
        <Icon name="start" />
        Start
      </NavLink>
      <div
        className={`nav-run ${demo ? "nav-demo" : live ? "nav-live" : ""}`}
        role="group"
        aria-labelledby="nav-run"
      >
        <span className="nav-caption" id="nav-run">
          {caption}
          {live && progress && <span className="nav-more">, {progress.doing}</span>}
        </span>
        <NavLink to={{ pathname: `${run}/map`, search: kept }}>
          {live ? <StepRing done={progress?.done ?? 0} /> : <Icon name="map" />}
          Live map
        </NavLink>
        <NavLink to={{ pathname: `${run}/results`, search: kept }}>
          <Icon name="results" />
          Results
        </NavLink>
      </div>
      <NavLink to="/review">
        <Icon name="review" />
        Review
      </NavLink>
      {running && !live && (
        <NavLink
          to={`${runPath(running.runId)}/map`}
          className="nav-other"
          aria-label={`${step}: ${running.documentId} is running. Open its live map`}
          title={`${running.documentId} is running`}
        >
          <StepRing done={progress?.done ?? 0} />
          {step}
        </NavLink>
      )}
    </nav>
  );
}
