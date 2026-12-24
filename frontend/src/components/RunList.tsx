import { useEffect, useState } from "react";
import { Link } from "react-router";
import { getRuns, type RunItem, type RunStatus } from "../api/runs";

/** Runs shown before the person asks for the others. */
const SHOWN = 5;

const STATUS_LABEL: Record<RunStatus, string> = {
  running: "Running",
  finished: "Finished",
  failed: "Failed",
  cancelled: "Cancelled",
};

const DATE = new Intl.DateTimeFormat("en-GB", { dateStyle: "medium", timeStyle: "short" });

/** The runs of this backend, latest first. Shows nothing without any, or without a backend. */
export function RunList() {
  const [runs, setRuns] = useState<RunItem[]>([]);
  const [all, setAll] = useState(false);

  useEffect(() => {
    const controller = new AbortController();
    // The form above already says when the backend can't be reached.
    getRuns(controller.signal).then(setRuns, () => undefined);
    return () => {
      controller.abort();
    };
  }, []);

  if (runs.length === 0) return null;
  return (
    <section className="run-list">
      <h2>Your runs</h2>
      <ul>
        {(all ? runs : runs.slice(0, SHOWN)).map(({ runId, documentId, startedAt, status }) => (
          <li key={runId}>
            <Link
              to={`/runs/${encodeURIComponent(runId)}/${status === "finished" ? "results" : "map"}`}
            >
              <span>{documentId}</span>
              <time dateTime={startedAt}>{DATE.format(new Date(startedAt))}</time>
              <b className={`run-status run-${status}`}>{STATUS_LABEL[status]}</b>
            </Link>
          </li>
        ))}
      </ul>
      {!all && runs.length > SHOWN && (
        <button
          type="button"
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
