import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { getHealth } from "../api/client";
import { config } from "../config";
import { BackendContext, type Backend } from "./context";

/** Pause between two questions while the backend doesn't answer. */
const RETRY_MS = 1000;
/** A busy backend can take a few seconds to answer. */
const TIMEOUT_MS = 8000;
/** Unanswered questions in a row before calling the connection lost. */
const LOST_AFTER = 2;

type State = Omit<Backend, "check">;

/** Keep asking the backend whether it is there, and share the answer. */
export function BackendProvider({ children }: { children: ReactNode }) {
  const [state, setState] = useState<State>(() => ({
    status: "starting",
    version: null,
    since: Date.now(),
    tries: 0,
    epoch: 0,
  }));
  const checkNow = useRef<() => void>(() => undefined);

  useEffect(() => {
    const controller = new AbortController();
    let timer = 0;
    let missed = 0;
    let asking = false;

    const ask = async () => {
      if (asking) return;
      asking = true;
      window.clearTimeout(timer);
      let wait = RETRY_MS;
      try {
        const { version } = await getHealth(
          AbortSignal.any([controller.signal, AbortSignal.timeout(TIMEOUT_MS)]),
        );
        missed = 0;
        wait = config.healthPollMs;
        setState((old) =>
          old.status === "up"
            ? old
            : { status: "up", version, since: Date.now(), tries: 0, epoch: old.epoch + 1 },
        );
      } catch {
        if (controller.signal.aborted) return;
        missed += 1;
        setState((old) => {
          if (old.status !== "up") return { ...old, tries: old.tries + 1 };
          if (missed < LOST_AFTER) return old;
          return { ...old, status: "lost", since: Date.now(), tries: missed };
        });
      } finally {
        asking = false;
      }
      timer = window.setTimeout(() => void ask(), wait);
    };
    const onVisible = () => {
      if (!document.hidden) void ask();
    };

    checkNow.current = () => void ask();
    void ask();
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      controller.abort();
      window.clearTimeout(timer);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, []);

  const backend = useMemo(
    () => ({
      ...state,
      check: () => {
        checkNow.current();
      },
    }),
    [state],
  );
  return <BackendContext value={backend}>{children}</BackendContext>;
}
