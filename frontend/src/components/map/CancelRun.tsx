import { useState } from "react";
import { cancelRun } from "../../api/runs";
import { runsChanged } from "../../shell/runWatch";
import { toast } from "../../toasts/store";
import { ProblemPanel } from "../ProblemPanel";

/** Asks once more before stopping the run, since what it has done so far is lost. */
export function CancelRun({ runId }: { runId: string }) {
  const [asking, setAsking] = useState(false);
  const [cancelling, setCancelling] = useState(false);
  const [error, setError] = useState<unknown>(null);

  const stop = () => {
    setCancelling(true);
    setError(null);
    // The stream then ends, which removes these buttons.
    cancelRun(runId).then(
      () => {
        toast(
          { kind: "info", title: "Run cancelled", text: "You can start another one." },
          `run-${runId}`,
        );
        runsChanged();
      },
      (reason: unknown) => {
        setCancelling(false);
        setError(reason);
      },
    );
  };

  if (error !== null) return <ProblemPanel error={error} onRetry={stop} />;
  if (!asking)
    return (
      <button
        type="button"
        className="btn btn-line btn-small"
        onClick={() => {
          setAsking(true);
        }}
      >
        Cancel the run
      </button>
    );
  return (
    <div className="cancel-run" role="group" aria-label="Cancel the run and lose its results?">
      <button
        type="button"
        className="btn btn-honey btn-small"
        disabled={cancelling}
        onClick={stop}
      >
        {cancelling ? "Cancelling" : "Stop and lose the results"}
      </button>
      <button
        type="button"
        className="btn btn-line btn-small"
        disabled={cancelling}
        onClick={() => {
          setAsking(false);
        }}
      >
        Keep going
      </button>
    </div>
  );
}
