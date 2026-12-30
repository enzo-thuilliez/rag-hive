import { useState, ViewTransition } from "react";
import { Link, NavLink, Outlet, useLocation, useMatch } from "react-router";
import { useBackend } from "../backend/context";
import { CombBackground } from "../comb/CombBackground";
import { DEMO_RUN_ID } from "../demo/demoRun";
import { ConnectionBanner } from "../shell/ConnectionBanner";
import { Launch } from "../shell/Launch";
import { useRuns } from "../shell/runWatch";
import { Toaster } from "../toasts/Toaster";
import { HealthBadge } from "./HealthBadge";

/** App shell: the living comb, navigation, backend state and toasts, around the current page. */
export function Layout() {
  const { search, pathname } = useLocation();
  const { status, epoch } = useBackend();
  const [skipped, setSkipped] = useState(false);
  const opened = useMatch("/runs/:runId/*")?.params.runId ?? null;
  const onMap = useMatch("/runs/:runId/map") !== null;
  const runs = useRuns(onMap ? opened : null);

  // The run links lead to the run on screen, else the latest one, else the simulation.
  const runId = opened ?? runs[0]?.runId ?? DEMO_RUN_ID;
  const run = `/runs/${encodeURIComponent(runId)}`;
  const kept = runId === DEMO_RUN_ID ? search : "";
  const working = runs.some((one) => one.status === "running");
  const links = [
    { to: "/", label: "Start", search },
    { to: `${run}/map`, label: "Live map", search: kept, working },
    { to: `${run}/results`, label: "Results", search: kept },
    { to: "/review", label: "Review", search: "" },
  ];
  const launching = status === "starting" && !skipped && opened !== DEMO_RUN_ID;

  // A page opened before the backend was there starts over with it, once. After a mere cut it
  // stays as it is, since something may be half written in it.
  const fresh = epoch > 0 && opened !== DEMO_RUN_ID;

  return (
    <>
      <CombBackground />
      <a className="skip-link" href="#main">
        Skip to the page
      </a>
      <header className="topbar">
        <Link to="/" className="wordmark">
          <svg viewBox="0 0 26 30" aria-hidden="true">
            <path d="M13 0 26 7.5v15L13 30 0 22.5v-15Z" />
            <path className="wordmark-honey" d="M4 15h18v5.2L13 25.4 4 20.2Z" />
          </svg>
          RAG Hive
        </Link>
        <nav aria-label="Main">
          {links.map(({ to, label, search: query, working: busy }) => (
            <NavLink key={label} to={{ pathname: to, search: query }} end={to !== "/review"}>
              {label}
              {busy && <i className="nav-working" title="A run is going on" />}
            </NavLink>
          ))}
        </nav>
        <HealthBadge />
      </header>
      <ConnectionBanner />
      <main id="main" tabIndex={-1}>
        {launching ? (
          <Launch
            onSkip={() => {
              setSkipped(true);
            }}
          />
        ) : (
          <ViewTransition
            key={`${pathname} ${String(fresh)}`}
            enter="page"
            exit="page"
            default="none"
          >
            <div className="page">
              <Outlet />
            </div>
          </ViewTransition>
        )}
      </main>
      <Toaster />
    </>
  );
}
