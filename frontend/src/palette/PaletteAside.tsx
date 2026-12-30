import { useEffect, useRef, useState } from "react";
import { cancelRun, type RunItem } from "../api/runs";
import { ProblemPanel } from "../components/ProblemPanel";
import { runsChanged } from "../shell/runWatch";

/** The keys that work, and what they do. */
const KEYS: readonly [name: string, does: string][] = [
  ["Tab", "Go to the next result, link, button or field"],
  ["Enter", "Open the first result while you type, or the one you are on"],
  ["Esc", "Close the palette"],
];

interface StopRunProps {
  run: RunItem;
  onBack: () => void;
  onClose: () => void;
}

/** Asks once more, since what the run has done so far is lost. */
export function StopRun({ run, onBack, onClose }: StopRunProps) {
  const [stopping, setStopping] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const keep = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    keep.current?.focus();
  }, []);
  const stop = () => {
    setStopping(true);
    setError(null);
    cancelRun(run.runId).then(
      () => {
        runsChanged();
        onClose();
      },
      (reason: unknown) => {
        setStopping(false);
        setError(reason);
      },
    );
  };
  return (
    <div className="palette-aside">
      <h2>Cancel this run?</h2>
      <p>
        <b>{run.documentId}</b> has no ranking yet. What it has done so far is lost.
      </p>
      {error !== null && <ProblemPanel error={error} onRetry={stop} />}
      <div className="palette-ways">
        <button ref={keep} type="button" className="btn btn-honey" onClick={onBack}>
          Keep it going
        </button>
        <button type="button" className="btn btn-line" disabled={stopping} onClick={stop}>
          {stopping ? "Cancelling" : "Cancel the run"}
        </button>
      </div>
    </div>
  );
}

/** Lists the keys of the palette. */
export function KeyHelp({ onBack }: { onBack: () => void }) {
  const back = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    back.current?.focus();
  }, []);
  return (
    <div className="palette-aside">
      <h2>Keyboard help</h2>
      <dl>
        {KEYS.map(([name, does]) => (
          <div key={name}>
            <dt>
              <kbd>{name}</kbd>
            </dt>
            <dd>{does}</dd>
          </div>
        ))}
      </dl>
      <div className="palette-ways">
        <button ref={back} type="button" className="btn btn-honey" onClick={onBack}>
          Back to the list
        </button>
      </div>
    </div>
  );
}
