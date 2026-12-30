import { useCallback, useEffect, useState } from "react";
import { useBackend } from "../../backend/context";

/** Something the backend has, on its way here. */
export interface Loaded<T> {
  /** The last answer. Kept while asking again. */
  data: T | null;
  /** What was thrown by the last request, `null` when it worked. */
  error: unknown;
  /** Whether a request is on its way. */
  loading: boolean;
  /** Ask again. */
  reload: () => void;
}

/** Call `load`, and again each time the backend comes back. `load` must not change. */
export function useLoad<T>(load: (signal: AbortSignal) => Promise<T>): Loaded<T> {
  const { epoch } = useBackend();
  const [state, setState] = useState<Omit<Loaded<T>, "reload">>({
    data: null,
    error: null,
    loading: true,
  });
  const [turn, setTurn] = useState(0);

  useEffect(() => {
    const controller = new AbortController();
    load(controller.signal).then(
      (data) => {
        if (!controller.signal.aborted) setState({ data, error: null, loading: false });
      },
      (error: unknown) => {
        if (!controller.signal.aborted) setState(({ data }) => ({ data, error, loading: false }));
      },
    );
    return () => {
      controller.abort();
    };
  }, [load, epoch, turn]);

  const reload = useCallback(() => {
    setState((old) => ({ ...old, loading: true }));
    setTurn((value) => value + 1);
  }, []);
  return { ...state, reload };
}
