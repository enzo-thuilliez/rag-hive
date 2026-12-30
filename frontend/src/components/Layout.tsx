import { Suspense, useState, ViewTransition } from "react";
import { Link, Outlet, useLocation, useMatch } from "react-router";
import { useBackend } from "../backend/context";
import { CombBackground } from "../comb/CombBackground";
import { DEMO_RUN_ID } from "../demo/demoRun";
import { Palette } from "../palette/Palette";
import { ConnectionBanner } from "../shell/ConnectionBanner";
import { Launch } from "../shell/Launch";
import { Nav } from "../shell/Nav";
import { useRunProgress } from "../shell/runProgress";
import { useRuns } from "../shell/runWatch";
import { useShownRun } from "../shell/shownRun";
import { Swarm } from "../shell/Swarm";
import { Toaster } from "../toasts/Toaster";
import { HealthBadge } from "./HealthBadge";
import { Waggle } from "./Waggle";

/** App shell: the living comb, navigation, backend state and toasts, around the current page. */
export function Layout() {
  const { pathname } = useLocation();
  const { status, epoch } = useBackend();
  // Once the person is in, the launch screen doesn't come back.
  const [entered, setEntered] = useState(false);
  const [swarm, setSwarm] = useState<{ x: number; y: number } | null>(null);
  const opened = useMatch("/runs/:runId/*")?.params.runId ?? null;
  const onMap = useMatch("/runs/:runId/map") !== null;
  const runs = useRuns(onMap ? opened : null);
  const running = runs.find((run) => run.status === "running") ?? null;
  // Its own map already follows it.
  const watched = onMap && running?.runId === opened;
  const progress = useRunProgress(status === "up" && !watched ? (running?.runId ?? null) : null);
  const launching = !entered && opened !== DEMO_RUN_ID;

  // A page opened before the backend was there starts over with it, once. After a mere cut it
  // stays as it is, since something may be half written in it.
  const fresh = epoch > 0 && opened !== DEMO_RUN_ID;

  const shown = useShownRun(runs, running);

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
        <Nav runs={runs} running={running} progress={progress} />
        <HealthBadge />
        <Palette shown={shown} progress={progress} />
      </header>
      <ConnectionBanner />
      <main id="main" tabIndex={-1}>
        {launching ? (
          <Launch
            onEnter={() => {
              setEntered(true);
            }}
            onWake={(x, y) => {
              setSwarm({ x, y });
            }}
          />
        ) : (
          // Above the transition: a page still on its way leaves the current one on screen.
          <Suspense
            fallback={
              <div className="page-coming">
                <Waggle label="Opening the page" />
              </div>
            }
          >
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
          </Suspense>
        )}
      </main>
      {swarm && (
        <Swarm
          {...swarm}
          onGone={() => {
            setSwarm(null);
          }}
        />
      )}
      <Toaster />
    </>
  );
}
