import { Link, NavLink, Outlet, useLocation, useMatch } from "react-router";
import { DEMO_RUN_ID } from "../demo/demoRun";
import { HealthBadge } from "./HealthBadge";

/** App shell: wordmark, navigation and backend health, above the current page. */
export function Layout() {
  const { search } = useLocation();
  const runId = useMatch("/runs/:runId/*")?.params.runId ?? DEMO_RUN_ID;
  const run = `/runs/${encodeURIComponent(runId)}`;
  const links = [
    { to: "/", label: "Grid" },
    { to: `${run}/map`, label: "Live map" },
    { to: `${run}/results`, label: "Results" },
    { to: "/review", label: "Review" },
  ];
  return (
    <>
      <header className="topbar">
        <Link to={{ pathname: "/", search }} className="wordmark">
          <svg viewBox="0 0 26 30" aria-hidden="true">
            <path d="M13 0 26 7.5v15L13 30 0 22.5v-15Z" />
            <path className="wordmark-honey" d="M4 15h18v5.2L13 25.4 4 20.2Z" />
          </svg>
          RAG Hive
        </Link>
        <nav aria-label="Main">
          {links.map(({ to, label }) => (
            <NavLink key={label} to={{ pathname: to, search }} end={to !== "/review"}>
              {label}
            </NavLink>
          ))}
        </nav>
        <HealthBadge />
      </header>
      <main>
        <Outlet />
      </main>
    </>
  );
}
