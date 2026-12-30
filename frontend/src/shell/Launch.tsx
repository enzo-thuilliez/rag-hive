import { useEffect, useState, type CSSProperties } from "react";
import { Link } from "react-router";
import { useBackend } from "../backend/context";
import { useComb } from "../comb/scene";
import { Waggle } from "../components/Waggle";
import { CopyCommand } from "../components/CopyCommand";
import { DEMO_RUN_ID } from "../demo/demoRun";
import { useElapsed } from "../hooks/useElapsed";
import { duration } from "../lib/duration";

/** A backend that is already up answers well before this. */
const QUIET_MS = 450;
/** Seconds after which it has probably not been started. */
const LONG_WAIT = 12;

/** Radius of a cell of the launch comb, and the distance between two neighbours' centres. */
const CELL = 7.6;
const HALF = (CELL * 0.866).toFixed(2);
const STEP = 14;

/** Three rings of cells around a middle one. */
const COMB = [-3, -2, -1, 0, 1, 2, 3].flatMap((row) =>
  Array.from({ length: 7 - Math.abs(row) }, (_, index) => {
    const column = index - (6 - Math.abs(row)) / 2;
    // Rings on a hexagonal grid: half the sum of the three axes' distances.
    const q = column - row / 2;
    const ring = (Math.abs(q) + Math.abs(row) + Math.abs(q + row)) / 2;
    return { x: column * STEP, y: row * STEP * 0.866, ring };
  }),
);

/** Fills the window while the backend starts: what is ready, what isn't, and what to do. */
export function Launch({ onSkip }: { onSkip: () => void }) {
  const [quiet, setQuiet] = useState(true);
  useEffect(() => {
    const timer = window.setTimeout(() => {
      setQuiet(false);
    }, QUIET_MS);
    return () => {
      window.clearTimeout(timer);
    };
  }, []);
  return quiet ? <div className="launch-quiet" /> : <LaunchScreen onSkip={onSkip} />;
}

function LaunchScreen({ onSkip }: { onSkip: () => void }) {
  const { since, tries } = useBackend();
  const seconds = useElapsed(since);
  const long = seconds >= LONG_WAIT;
  // The honey rises quickly, then ever more slowly: it shows time passing, not a share done.
  useComb("night", 0.62 * (1 - Math.exp(-seconds / 9)) + 0.06);

  return (
    <section className="launch">
      <title>Waking the hive · RAG Hive</title>
      <div className="launch-stage">
        <div className="launch-comb">
          <svg viewBox="-50 -50 100 100" aria-hidden="true">
            {COMB.map(({ x, y, ring }) => (
              <path
                key={`${String(x)} ${String(y)}`}
                style={{ "--ring": ring } as CSSProperties}
                d={`M${String(x)} ${String(y - CELL)}l${HALF} ${String(CELL / 2)}v${String(CELL)}l-${HALF} ${String(CELL / 2)}-${HALF}-${String(CELL / 2)}v-${String(CELL)}Z`}
              />
            ))}
          </svg>
          <Waggle
            large
            label={long ? "Still waiting for the backend" : "Waiting for the backend"}
          />
        </div>
      </div>
      <div className="launch-text">
        <h1 className="stretch">{long ? "The hive sleeps in" : "Waking the hive"}</h1>
        <ol className="launch-steps">
          <li className="launch-done">
            <b>Interface</b> <span>Ready</span>
          </li>
          <li className="launch-now">
            <b>Backend</b>{" "}
            <span>
              {tries === 0 ? "Asking" : `No answer yet, asked ${String(tries)} times`},{" "}
              <time>{duration(seconds)}</time>
            </span>
          </li>
          <li>
            <b>Documents and components</b> <span>Next</span>
          </li>
        </ol>
        {long ? (
          <div className="launch-help">
            <p>
              It usually answers within a few seconds. If nothing is running in your terminal, start
              it from the repository. This page moves on by itself.
            </p>
            <CopyCommand command="make dev" />
          </div>
        ) : (
          <p className="launch-help">This page moves on by itself as soon as it answers.</p>
        )}
        <div className="launch-ways">
          <Link className="btn" to={`/runs/${DEMO_RUN_ID}/map`}>
            Watch a simulated run meanwhile
          </Link>
          <button type="button" className="text-button" onClick={onSkip}>
            Look around without it
          </button>
        </div>
      </div>
    </section>
  );
}
