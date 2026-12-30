import { useEffect, useId, useMemo, useRef, useState } from "react";
import { useNavigate } from "react-router";
import { getDocuments, type DocumentItem } from "../api/client";
import { getReviews, type ReviewDocument } from "../api/reviews";
import { getRuns, type RunItem } from "../api/runs";
import { ripple } from "../comb/scene";
import { ProblemPanel } from "../components/ProblemPanel";
import { Icon } from "../shell/icons";
import type { RunProgress } from "../shell/runProgress";
import { toast } from "../toasts/store";
import { allEntries, search, type Entry } from "./entries";
import { KeyHelp, StopRun } from "./PaletteAside";

/** What the backend lists. */
export interface Lists {
  runs: readonly RunItem[];
  documents: readonly DocumentItem[];
  reviews: readonly ReviewDocument[];
}

interface PaletteBodyProps {
  /** Whether to go straight to the field. */
  typing: boolean;
  /** The lists as last known. */
  lists: Lists;
  onLists: (change: (before: Lists) => Lists) => void;
  shown: string;
  progress: RunProgress | null;
  onClose: () => void;
}

/** Under this, waiting says nothing. */
const QUIET_MS = 500;

/** Ask for the three lists. Each shows as soon as it is there. */
function useLists(onLists: PaletteBodyProps["onLists"]) {
  const [turn, setTurn] = useState(0);
  const [waiting, setWaiting] = useState(false);
  const [error, setError] = useState<unknown>(null);

  useEffect(() => {
    const controller = new AbortController();
    const { signal } = controller;
    const slow = window.setTimeout(() => {
      setWaiting(true);
    }, QUIET_MS);
    const put = (part: Partial<Lists>) => {
      if (!signal.aborted) onLists((before) => ({ ...before, ...part }));
    };
    void Promise.allSettled([
      getRuns(signal).then((runs) => {
        put({ runs });
      }),
      getDocuments(signal).then((documents) => {
        put({ documents });
      }),
      getReviews(signal).then((reviews) => {
        put({ reviews });
      }),
    ]).then((results) => {
      if (signal.aborted) return;
      window.clearTimeout(slow);
      setWaiting(false);
      const failed = results.find((result) => result.status === "rejected");
      setError(failed ? (failed.reason as unknown) : null);
    });
    return () => {
      controller.abort();
      window.clearTimeout(slow);
    };
  }, [onLists, turn]);

  const again = () => {
    setError(null);
    setTurn((value) => value + 1);
  };
  return { waiting, error, again };
}

/** A title with the letters that match set apart. */
function Lit({ text, hits }: { text: string; hits: ReadonlySet<number> }) {
  const parts: { text: string; hit: boolean }[] = [];
  for (let at = 0; at < text.length; at += 1) {
    const hit = hits.has(at);
    const last = parts.at(-1);
    if (last?.hit === hit) last.text += text.charAt(at);
    else parts.push({ text: text.charAt(at), hit });
  }
  return parts.map((part, index) =>
    part.hit ? <mark key={index}>{part.text}</mark> : <span key={index}>{part.text}</span>,
  );
}

function copy(command: string): void {
  navigator.clipboard.writeText(command).then(
    () => {
      toast({ kind: "done", title: "Copied", text: `Run ${command} in the repository.` });
    },
    () => {
      toast({
        kind: "info",
        title: "Couldn't copy",
        text: `The browser refused. Type ${command} in the repository.`,
      });
    },
  );
}

/** The inside of the open palette: a field, and a comb of what it finds. */
export function PaletteBody(props: PaletteBodyProps) {
  const { typing, lists, onLists, shown, progress, onClose } = props;
  const navigate = useNavigate();
  const id = useId();
  const [now] = useState(() => Date.now());
  const [query, setQuery] = useState("");
  const [view, setView] = useState<"list" | "help" | { stop: RunItem }>("list");
  const { waiting, error, again } = useLists(onLists);
  const list = useRef<HTMLDivElement>(null);

  const groups = useMemo(
    () => search(allEntries({ ...lists, shown, progress, now }), query),
    [lists, shown, progress, now, query],
  );
  const first = groups[0]?.found[0];
  const count = groups.reduce((sum, { found }) => sum + found.length, 0);

  const choose = ({ deed }: Entry) => {
    if ("help" in deed) setView("help");
    else if ("stop" in deed) setView(deed);
    else {
      onClose();
      if ("copy" in deed) copy(deed.copy);
      else {
        void navigate(deed.to);
        document.getElementById("main")?.focus({ preventScroll: true });
      }
    }
  };
  const back = () => {
    setView("list");
  };

  if (view !== "list")
    return (
      <div className="palette-plate">
        {view === "help" ? (
          <KeyHelp onBack={back} />
        ) : (
          <StopRun run={view.stop} onBack={back} onClose={onClose} />
        )}
      </div>
    );

  return (
    <div className="palette-plate">
      {/* A form, so that Enter opens the first result, also on a phone's keyboard. */}
      <form
        className="palette-field"
        role="search"
        onSubmit={(event) => {
          event.preventDefault();
          if (first) choose(first);
        }}
      >
        <input
          type="text"
          aria-label="Find a page, a run, a document or an action"
          aria-describedby={`${id}-hint`}
          placeholder="Where to?"
          autoComplete="off"
          autoCapitalize="off"
          spellCheck={false}
          enterKeyHint="go"
          data-first={typing ? "" : undefined}
          value={query}
          onChange={(event) => {
            setQuery(event.target.value);
            list.current?.scrollTo(0, 0);
          }}
        />
        <button type="button" className="palette-close" aria-label="Close" onClick={onClose}>
          <Icon name="failed" />
        </button>
      </form>
      <div className="palette-scroll" ref={list}>
        {groups.map(({ name, found }) => (
          <section key={name} aria-labelledby={`${id}-${name}`} className="palette-group">
            <h2 id={`${id}-${name}`}>{name}</h2>
            <ul>
              {found.map((entry) => (
                <li key={entry.id}>
                  <button
                    type="button"
                    className={`palette-entry palette-${entry.icon} ${entry === first ? "palette-next" : ""}`}
                    onClick={(event) => {
                      const box = event.currentTarget.getBoundingClientRect();
                      ripple(box.x + 40, box.y + box.height / 2);
                      choose(entry);
                    }}
                  >
                    <span className="palette-cell">
                      <Icon name={entry.icon} bare />
                    </span>
                    <span className="palette-title">
                      <Lit text={entry.title} hits={entry.hits} />
                    </span>{" "}
                    <small>{entry.detail}</small>
                  </button>
                </li>
              ))}
            </ul>
          </section>
        ))}
        {count === 0 && (
          <p className="palette-none">
            Nothing matches <b>{query}</b>. Try part of a document's name, a page, or a word such as
            failed.
          </p>
        )}
        {waiting && <p className="palette-none">Loading runs and documents</p>}
        {error !== null && <ProblemPanel error={error} onRetry={again} />}
      </div>
      <p className="palette-foot">
        <span className="palette-hint" id={`${id}-hint`}>
          <kbd>Enter</kbd> opens the first result, <kbd>Esc</kbd> closes
        </span>
        <span role="status">{count === 1 ? "1 result" : `${String(count)} results`}</span>
      </p>
    </div>
  );
}
