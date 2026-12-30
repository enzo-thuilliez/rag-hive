/** Turns a failure into something the person can act on. */
import { ApiError } from "../api/client";

/** A failure, explained. */
export interface Problem {
  title: string;
  /** What happened, in a sentence or two. */
  cause: string;
  /** What to do about it. */
  next: string;
  /** A command that fixes it, to run in the repository. */
  command: string | null;
  /** Whether trying the same thing again can work. */
  retry: boolean;
  /** The message as received, for a bug report. */
  detail: string;
}

/** Statuses the dev server or a proxy answers with when nothing listens behind it. */
const UNREACHABLE: readonly (number | null)[] = [null, 502, 503, 504];

/** The command a backend message names between backquotes, such as `make corpus`. */
export function commandIn(message: string): string | null {
  return /`((?:make|uv|ollama|pnpm|git) [^`]+)`/.exec(message)?.[1] ?? null;
}

/** A backend message as a sentence: capital first, full stop last, no backquotes. */
function sentence(message: string): string {
  const text = message.replaceAll("`", "").trim();
  const end = /[.!?]$/.test(text) ? "" : ".";
  return text.charAt(0).toUpperCase() + text.slice(1) + end;
}

/** Whether the backend couldn't be reached at all. */
export function isUnreachable(error: unknown): boolean {
  return error instanceof ApiError && UNREACHABLE.includes(error.status);
}

/** Explain `error`. A cause nobody knows is said to be unknown, never guessed. */
export function explain(error: unknown): Problem {
  const detail = error instanceof Error ? error.message : String(error);
  const command = commandIn(detail);
  const next = command === null ? "" : "Run this in the repository, then try again.";

  if (error instanceof ApiError && detail.endsWith("unexpected body"))
    return {
      title: "The backend and this page don't match",
      cause: "The backend answered, but not in the form this page knows.",
      next: "They are probably two different versions. Restart both, then reload the page.",
      command: "make dev",
      retry: true,
      detail,
    };
  if (isUnreachable(error))
    return {
      title: "The backend isn't answering",
      cause: "It is still starting, or it has stopped.",
      next: "This page keeps trying. If nothing is running, start it from the repository.",
      command: "make dev",
      retry: true,
      detail,
    };
  const status = error instanceof ApiError ? error.status : undefined;
  switch (status) {
    case 404:
      return {
        title: "The hive doesn't have this",
        cause: sentence(detail),
        next: next || "Check the address, or go back to the start page.",
        command,
        retry: command !== null,
        detail,
      };
    case 409:
      if (detail.startsWith("the run failed"))
        return {
          title: "This run has no results",
          cause: sentence(detail),
          next: "The live map shows how far it got. Start another run to get a ranking.",
          command,
          retry: false,
          detail,
        };
      return {
        title: "Not right now",
        cause: sentence(detail),
        next: next || "Try again once that has changed.",
        command,
        retry: true,
        detail,
      };
    case 413:
    case 415:
      return {
        title: "This file can't be used",
        cause: sentence(detail),
        next: "Pick another PDF.",
        command: null,
        retry: false,
        detail,
      };
    case 400:
    case 422:
      return {
        title: "The backend refused this",
        cause: sentence(detail),
        next: next || "Change what the message points at, then try again.",
        command,
        retry: command !== null,
        detail,
      };
    case 500:
      return {
        title: "The backend ran into an error",
        cause: "It failed while answering. The reason is in the terminal where it runs.",
        next: "Read the last lines there, then try again.",
        command: null,
        retry: true,
        detail,
      };
    default:
      return {
        title: "Something went wrong",
        cause: "This failure isn't one the page knows.",
        next: next || "Try again. If it comes back, the details below help to report it.",
        command,
        retry: true,
        detail,
      };
  }
}
