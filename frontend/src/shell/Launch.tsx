import {
  useEffect,
  useEffectEvent,
  useLayoutEffect,
  useRef,
  useState,
  type CSSProperties,
} from "react";
import { Link } from "react-router";
import { useBackend } from "../backend/context";
import { ripple, useComb } from "../comb/scene";
import { Waggle } from "../components/Waggle";
import { CopyCommand } from "../components/CopyCommand";
import { DEMO_RUN_ID } from "../demo/demoRun";
import { useElapsed } from "../hooks/useElapsed";
import { duration } from "../lib/duration";

/** A backend that is already up answers well before this. */
const QUIET_MS = 450;
/** How long the hive takes to wake once the backend answers. The page then comes at once. */
const WAKE_MS = 460;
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

interface LaunchProps {
  /** Time to show the page: the backend answered, or the person doesn't want to wait. */
  onEnter: () => void;
  /** The backend just answered while this screen was up. Gives the middle of its comb. */
  onWake: (x: number, y: number) => void;
}

/** Fills the window while the backend starts: what is ready, what isn't, and what to do. */
export function Launch({ onEnter, onWake }: LaunchProps) {
  const awake = useBackend().status !== "starting";
  const [quiet, setQuiet] = useState(true);
  useEffect(() => {
    const timer = window.setTimeout(() => {
      setQuiet(false);
    }, QUIET_MS);
    return () => {
      window.clearTimeout(timer);
    };
  }, []);
  const enter = useEffectEvent(onEnter);
  // Before the first paint, so that nothing flashes when the backend is already up.
  useLayoutEffect(() => {
    if (awake && quiet) enter();
  }, [awake, quiet]);
  return quiet ? (
    <div className="launch-quiet" />
  ) : (
    <LaunchScreen awake={awake} onEnter={onEnter} onWake={onWake} />
  );
}

function LaunchScreen({ awake, onEnter, onWake }: LaunchProps & { awake: boolean }) {
  const { since, tries } = useBackend();
  const elapsed = useElapsed(since);
  const seconds = awake ? 0 : elapsed;
  const long = seconds >= LONG_WAIT;
  const stage = useRef<HTMLDivElement>(null);
  // The honey rises quickly, then ever more slowly: it shows time passing, not a share done.
  useComb("night", awake ? 1 : 0.62 * (1 - Math.exp(-seconds / 9)) + 0.06);

  const enter = useEffectEvent(onEnter);
  const wake = useEffectEvent(onWake);
  useEffect(() => {
    if (!awake) return;
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
      enter();
      return;
    }
    const box = stage.current?.getBoundingClientRect();
    if (box) {
      const [x, y] = [box.x + box.width / 2, box.y + box.height / 2];
      ripple(x, y);
      wake(x, y);
    }
    const timer = window.setTimeout(() => {
      enter();
    }, WAKE_MS);
    return () => {
      window.clearTimeout(timer);
    };
  }, [awake]);

  return (
    <section className={awake ? "launch launch-awake" : "launch"}>
      <title>Waking the hive · RAG Hive</title>
      <div className="launch-stage">
        <div className="launch-comb" ref={stage}>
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
        <h1 className="stretch">
          {awake ? "The hive is awake" : long ? "The hive sleeps in" : "Waking the hive"}
        </h1>
        <ol className="launch-steps">
          <li className="launch-done">
            <b>Interface</b> <span>Ready</span>
          </li>
          <li className={awake ? "launch-done" : "launch-now"}>
            <b>Backend</b>{" "}
            <span>
              {awake ? (
                "Answers"
              ) : (
                <>
                  {tries < 2 ? "Asking" : `No answer yet, asked ${String(tries)} times`},{" "}
                  <time>{duration(seconds)}</time>
                </>
              )}
            </span>
          </li>
          <li className={awake ? "launch-now" : undefined}>
            <b>Documents and components</b> <span>{awake ? "Loading" : "Next"}</span>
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
          <button type="button" className="text-button" onClick={onEnter}>
            Look around without it
          </button>
        </div>
      </div>
    </section>
  );
}
