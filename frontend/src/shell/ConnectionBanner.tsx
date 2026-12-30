import { useEffect, useRef } from "react";
import { useBackend } from "../backend/context";
import { useElapsed } from "../hooks/useElapsed";
import { duration } from "../lib/duration";
import { toast } from "../toasts/store";

function Lost() {
  const { since, check } = useBackend();
  const seconds = useElapsed(since);
  return (
    <div className="banner" role="alert">
      <p>
        <b>The backend stopped answering.</b> What is on screen stays. Trying again every second,{" "}
        <time aria-hidden="true">{duration(seconds)}</time>
      </p>
      <button type="button" className="btn btn-small" onClick={check}>
        Try now
      </button>
    </div>
  );
}

/** Says when the backend is lost, and when it is back. */
export function ConnectionBanner() {
  const { status } = useBackend();
  const before = useRef(status);
  useEffect(() => {
    if (status === "up" && before.current === "lost")
      toast({ kind: "done", title: "The backend is back", text: "Everything works again." });
    before.current = status;
  }, [status]);
  return status === "lost" ? <Lost /> : null;
}
