/** What the palette offers, and how it is searched. */
import type { DocumentItem } from "../api/client";
import type { ReviewDocument } from "../api/reviews";
import type { RunItem, RunStatus } from "../api/runs";
import { DEMO_RUN_ID } from "../demo/demoRun";
import type { IconName } from "../shell/icons";
import { stepText, type RunProgress } from "../shell/runProgress";
import { match } from "./fuzzy";

/** What choosing an entry does. */
export type Deed =
  | { to: string }
  /** Copy a command. */
  | { copy: string }
  /** Ask, then stop this run. */
  | { stop: RunItem }
  | { help: true };

/** One line of the palette. */
export interface Entry {
  id: string;
  title: string;
  detail: string;
  /** Other words that find it. */
  words: string;
  icon: IconName;
  deed: Deed;
  /** Only shown once searched for. */
  hidden?: boolean;
}

/** A kind of entries. */
export interface Group {
  name: string;
  entries: Entry[];
}

/** An entry that matches, with the letters that do. */
export interface Found extends Entry {
  hits: ReadonlySet<number>;
}

/** Everything the palette knows. The lists are empty until they have loaded. */
export interface Known {
  runs: readonly RunItem[];
  documents: readonly DocumentItem[];
  reviews: readonly ReviewDocument[];
  /** The run that Live map and Results lead to. */
  shown: string;
  progress: RunProgress | null;
  /** Epoch milliseconds, for "2 hours ago". */
  now: number;
}

/** Entries of one kind shown before searching, and while searching. */
const [FEW, MANY] = [4, 8];

const STATUS: Record<RunStatus, { icon: IconName; label: string }> = {
  running: { icon: "play", label: "Running" },
  finished: { icon: "results", label: "Finished" },
  failed: { icon: "failed", label: "Failed" },
  cancelled: { icon: "cancelled", label: "Cancelled" },
};

const AGO = new Intl.RelativeTimeFormat("en", { numeric: "auto" });
const UNITS = [
  ["day", 86_400],
  ["hour", 3600],
  ["minute", 60],
] as const;

/** A past moment as people say it: `just now`, `2 hours ago`, `yesterday`. */
export function ago(iso: string, now: number): string {
  const seconds = Math.max(0, (now - Date.parse(iso)) / 1000);
  for (const [unit, size] of UNITS)
    if (seconds >= size) return AGO.format(-Math.floor(seconds / size), unit);
  return "just now";
}

function runEntry(run: RunItem, { documents, progress, now }: Known): Entry {
  const { runId, documentId, startedAt, status } = run;
  const { icon, label } = STATUS[status];
  const page = status === "finished" ? "results" : "map";
  const where = status === "running" && progress ? `, ${stepText(progress).toLowerCase()}` : "";
  return {
    id: `run-${runId}`,
    title: documents.find(({ id }) => id === documentId)?.title ?? documentId,
    detail: `${label}${where}, ${status === "running" ? "started " : ""}${ago(startedAt, now)}`,
    words: `run ${label} ${page} ${documentId} ${runId}`,
    icon,
    deed: { to: `/runs/${encodeURIComponent(runId)}/${page}` },
  };
}

function documentEntries({ documents, reviews }: Known): Entry[] {
  const ready = documents.filter((document) => document.ready);
  const benchmarks = ready.map(({ id, title, pages }): Entry => ({
    id: `benchmark-${id}`,
    title: `Benchmark ${title}`,
    detail: pages === null ? "Start page" : `${String(pages)} pages`,
    words: `document start run pdf ${id}`,
    icon: "start",
    deed: { to: `/?document=${encodeURIComponent(id)}` },
  }));
  const questions = reviews.map(({ id, title, undecided }): Entry => ({
    id: `review-${id}`,
    title: `Review ${title}`,
    detail: undecided === 0 ? "All decided" : `${String(undecided)} to review`,
    words: `document questions golden ${id}`,
    icon: "review",
    deed: { to: `/review/${encodeURIComponent(id)}` },
    hidden: true,
  }));
  const missing = documents
    .filter((document) => !document.ready)
    .map(({ id, title }): Entry => ({
      id: `missing-${id}`,
      title,
      detail: "Not downloaded. Copies make corpus",
      words: `document download pdf ${id}`,
      icon: "download",
      deed: { copy: "make corpus" },
      hidden: true,
    }));
  return [...benchmarks, ...questions, ...missing];
}

/** Every entry, by kind. */
export function allEntries(known: Known): Group[] {
  const { runs, shown } = known;
  const run = `/runs/${encodeURIComponent(shown)}`;
  const demo = shown === DEMO_RUN_ID;
  const which = demo
    ? "Simulated run"
    : (runs.find(({ runId }) => runId === shown)?.documentId ?? "Latest run");
  const running = runs.find(({ status }) => status === "running");
  const page = (title: string, detail: string, words: string, icon: IconName, to: string) => ({
    id: `page-${icon}`,
    title,
    detail,
    words: `page ${words}`,
    icon,
    deed: { to },
  });
  return [
    {
      name: "Pages",
      entries: [
        page("Start", "Pick a PDF and run", "home new upload components grid", "start", "/"),
        page("Live map", which, "agents hexagons events", "map", `${run}/map`),
        page("Results", which, "ranking scores best", "results", `${run}/results`),
        page("Review", "Accept or reject questions", "golden draft", "review", "/review"),
      ],
    },
    { name: "Runs", entries: runs.map((item) => runEntry(item, known)) },
    { name: "Documents", entries: documentEntries(known) },
    {
      name: "Actions",
      entries: [
        ...(running
          ? [
              {
                id: "stop",
                title: "Cancel the run",
                detail: `${running.documentId}, asks first`,
                words: "stop kill abort running",
                icon: "stop" as const,
                deed: { stop: running },
              },
            ]
          : []),
        {
          id: "demo",
          title: "Watch the simulated run",
          detail: "Made-up data",
          words: "demo example play",
          icon: "play",
          deed: { to: `/runs/${DEMO_RUN_ID}/map` },
        },
        {
          id: "copy",
          title: "Copy make dev",
          detail: "Starts the backend",
          words: "command terminal server",
          icon: "copy",
          deed: { copy: "make dev" },
        },
        {
          id: "help",
          title: "Keyboard help",
          detail: "What each key does",
          words: "shortcuts keys hotkeys",
          icon: "keys",
          deed: { help: true },
        },
      ],
    },
  ];
}

const NONE: ReadonlySet<number> = new Set();

/** The groups that answer `query`, best first. Everything common, in order, without one. */
export function search(
  groups: readonly Group[],
  query: string,
): { name: string; found: Found[] }[] {
  if (query.trim() === "")
    return groups
      .map(({ name, entries }) => ({
        name,
        found: entries
          .filter(({ hidden }) => !hidden)
          .slice(0, FEW)
          .map((entry) => ({ ...entry, hits: NONE })),
      }))
      .filter(({ found }) => found.length > 0);

  return groups
    .map(({ name, entries }) => {
      const scored = entries
        .flatMap((entry) => {
          const result = match(query, entry.title, `${entry.words} ${entry.detail}`);
          return result ? [{ score: result.score, found: { ...entry, hits: result.hits } }] : [];
        })
        // Stable, so equals stay latest first.
        .sort((a, b) => b.score - a.score)
        .slice(0, MANY);
      return { name, best: scored[0]?.score ?? 0, found: scored.map(({ found }) => found) };
    })
    .filter(({ found }) => found.length > 0)
    .sort((a, b) => b.best - a.best);
}
