import { useState } from "react";
import { Link } from "react-router";
import type { RunItem, RunStatus } from "../api/runs";
import { DEMO_RUN_ID } from "../demo/demoRun";
import { ago } from "./start/ago";
import { useNow } from "./start/useNow";

/** Runs shown before the person asks for the others. */
const SHOWN = 5;

/** What a status is called, where its link leads, and the sign in its cell. */
const STATUS: Record<RunStatus, { label: string; link: string; sign: string }> = {
  running: { label: "Running", link: "Watch it live", sign: "M6 12h.1M12 12h.1M18 12h.1" },
  finished: { label: "Finished", link: "See the ranking", sign: "m6 12.5 4.2 4.2L18 8" },
  failed: { label: "Failed", link: "See what went wrong", sign: "M12 5v8M12 18v.1" },
  cancelled: { label: "Cancelled", link: "Open its map", sign: "M7 12h10" },
};

const DATE = new Intl.DateTimeFormat("en-GB", { dateStyle: "full", timeStyle: "short" });

interface RunListProps {
  /** Latest first, `null` while they load. */
  runs: readonly RunItem[] | null;
  /** Titles of the documents, by id. */
  titles?: ReadonlyMap<string, string>;
}

/** The runs of this backend, latest first. */
export function RunList({ runs, titles }: RunListProps) {
  const [all, setAll] = useState(false);
  const now = useNow();
  if (runs === null) return null;
  return (
    <section className="run-list">
      <h2>Your runs</h2>
      {runs.length === 0 && (
        <div className="run-none">
          <svg viewBox="0 0 132 88" aria-hidden="true">
            <path d="M34 4 62 20v32L34 68 6 52V20Z" />
            <path d="M98 4l28 16v32L98 68 70 52V20Z" />
          </svg>
          <p>
            <b>The first cell is waiting.</b> Pick a document above and start: every run is kept
            here, with its ranking. Not sure yet?{" "}
            <Link to={`/runs/${DEMO_RUN_ID}/map`}>Watch a simulated run</Link>.
          </p>
        </div>
      )}
      <ul>
        {(all ? runs : runs.slice(0, SHOWN)).map(({ runId, documentId, startedAt, status }) => {
          const { label, link, sign } = STATUS[status];
          const then = new Date(startedAt);
          return (
            <li key={runId}>
              <Link
                className={`run run-${status}`}
                to={`/runs/${encodeURIComponent(runId)}/${status === "finished" ? "results" : "map"}`}
              >
                <svg className="run-cell" viewBox="0 0 24 27.7" aria-hidden="true">
                  <path className="run-wax" d="m12 0 12 6.9v13.9l-12 6.9L0 20.8V6.9Z" />
                  <path className="run-sign" d={sign} transform="translate(0 1.8)" />
                </svg>
                <span className="run-title">{titles?.get(documentId) ?? documentId}</span>
                <span className="run-facts">
                  <b>{label}</b>{" "}
                  <time dateTime={startedAt} title={DATE.format(then)}>
                    {ago(then.getTime(), now)}
                  </time>
                </span>
                <span className="run-go">{link}</span>
              </Link>
            </li>
          );
        })}
      </ul>
      {!all && runs.length > SHOWN && (
        <button
          type="button"
          className="btn btn-line"
          onClick={() => {
            setAll(true);
          }}
        >
          Show all {runs.length} runs
        </button>
      )}
    </section>
  );
}
