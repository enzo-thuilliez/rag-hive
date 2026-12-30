import { createContext, use } from "react";

/** `starting`: it never answered. `lost`: it did, and stopped. */
export type BackendStatus = "starting" | "up" | "lost";

/** The backend as the interface sees it. */
export interface Backend {
  status: BackendStatus;
  /** Its version, once it answered. */
  version: string | null;
  /** When this status began, in epoch milliseconds. */
  since: number;
  /** Questions left unanswered since then. */
  tries: number;
  /** Goes up each time the backend comes back. Depend on it to load data again. */
  epoch: number;
  /** Ask again now rather than at the next turn. */
  check: () => void;
}

/** Holds the backend's state. Without a provider the backend is taken to be up. */
export const BackendContext = createContext<Backend>({
  status: "up",
  version: null,
  since: 0,
  tries: 0,
  epoch: 0,
  check: () => undefined,
});

/** The backend's state, live. */
export function useBackend(): Backend {
  return use(BackendContext);
}
