import { useRef, useState, type ReactNode } from "react";
import { Link, useNavigate, useSearchParams } from "react-router";
import { startRun, uploadDocument, type ChosenComponents, type DocumentItem } from "../api/client";
import type { RunItem } from "../api/runs";
import { runsChanged } from "../shell/runWatch";
import { dismiss, toast } from "../toasts/store";
import { Bee } from "./Bee";
import { ProblemPanel } from "./ProblemPanel";
import { ago } from "./start/ago";
import { DocumentPicker, OWN_PDF } from "./start/DocumentPicker";
import { DropOverlay } from "./start/DropOverlay";
import { isPdf, useFileDrop } from "./start/useFileDrop";
import type { Loaded } from "./start/useLoad";
import { useNow } from "./start/useNow";

const TOAST = "start";
/** URL parameter that names a document to start with, for links from elsewhere in the app. */
const ASKED = "document";

/** What the start button is doing. */
type Phase = "idle" | "uploading" | "starting";

const PHASE_TEXT: Record<Phase, string> = {
  idle: "Start the run",
  uploading: "Sending the PDF",
  starting: "Starting",
};

function noteOn(document: DocumentItem | undefined): string {
  return document && document.goldenQuestions > 0
    ? `Scored on its ${String(document.goldenQuestions)} reviewed questions.`
    : "The local LLM writes the questions, so Ollama must be running.";
}

/** Takes the place of the start button while the hive is busy: one run at a time. */
function Going({ run, title }: { run: RunItem; title: string }) {
  const now = useNow();
  return (
    <div className="bar bar-going">
      <p>
        <b role="status">A run is going on</b>
        <span>
          {title}, started {ago(Date.parse(run.startedAt), now)}.{" "}
          <i>The hive takes one at a time.</i>
        </span>
      </p>
      <Link className="btn btn-honey" to={`/runs/${encodeURIComponent(run.runId)}/map`}>
        Watch it live
      </Link>
    </div>
  );
}

interface StartRunProps {
  documents: Loaded<DocumentItem[]>;
  /** What the Planner may choose from, `null` for everything that can run. */
  components: ChosenComponents | null;
  /** The run going on, if any. */
  running?: RunItem | null;
  /** Called when a start fails, since another run may be the reason. */
  onRefused?: () => void;
  /** The hive, between the document and the button. */
  children?: ReactNode;
}

/** Pick a document of the library or a PDF, start the workflow on it, and open its live map. */
export function StartRun(props: StartRunProps) {
  const { documents, components, running = null, onRefused, children } = props;
  const navigate = useNavigate();
  const [params, setParams] = useSearchParams();
  const [choice, setChoice] = useState<string | null>(null);
  const [file, setFile] = useState<File | null>(null);
  const [refusal, setRefusal] = useState<string | null>(null);
  const [phase, setPhase] = useState<Phase>("idle");
  const [error, setError] = useState<unknown>(null);
  /** The last PDF sent, so a second try doesn't send it again. */
  const sent = useRef<{ file: File; id: string } | null>(null);
  const picker = useRef<HTMLFieldSetElement>(null);

  // The refusal was about that other run, and the page now says so by itself.
  if (running && error !== null) setError(null);

  const ready = documents.data?.filter((one) => one.ready) ?? [];
  const asked = ready.find(({ id }) => id === params.get(ASKED))?.id;
  const picked = asked ?? choice ?? ready[0]?.id ?? OWN_PDF;
  const document = ready.find(({ id }) => id === picked);
  const title = picked === OWN_PDF ? file?.name : document?.title;

  const pick = (value: string) => {
    setChoice(value);
    setError(null);
    // The link has been followed: from here on the choice is the person's.
    if (params.has(ASKED))
      setParams(
        (old) => {
          old.delete(ASKED);
          return old;
        },
        { replace: true },
      );
  };

  const takeFiles = (files: File[]) => {
    const pdf = files.find(isPdf);
    if (!pdf) {
      setRefusal(`${files[0]?.name ?? "This file"} is not a PDF. The hive only reads PDFs.`);
      return;
    }
    setRefusal(files.length > 1 ? `One PDF at a time: ${pdf.name} was taken.` : null);
    setFile(pdf);
    pick(OWN_PDF);
  };
  const drag = useFileDrop((files) => {
    takeFiles(files);
    // Dropped from further down the page, the answer would be off screen.
    picker.current?.scrollIntoView({ block: "nearest" });
  });

  const documentId = async (): Promise<string> => {
    if (picked !== OWN_PDF || !file) return picked;
    if (sent.current?.file === file) return sent.current.id;
    setPhase("uploading");
    toast({ kind: "busy", title: "Sending the PDF", text: file.name }, TOAST);
    const { documentId: id } = await uploadDocument(file);
    sent.current = { file, id };
    return id;
  };

  const start = async () => {
    if (phase !== "idle" || running || title === undefined) return;
    setError(null);
    setPhase("starting");
    try {
      const id = await documentId();
      setPhase("starting");
      toast({ kind: "busy", title: "Starting the run", text: title }, TOAST);
      const { runId } = await startRun(id, components);
      toast({ kind: "done", title: "The run has started", text: title }, TOAST);
      runsChanged();
      await navigate(`/runs/${encodeURIComponent(runId)}/map`);
    } catch (reason) {
      dismiss(TOAST);
      setError(reason);
      setPhase("idle");
      onRefused?.();
    }
  };

  return (
    <form
      className="start"
      onSubmit={(event) => {
        event.preventDefault();
        void start();
      }}
    >
      <DropOverlay drag={drag} />
      <DocumentPicker
        ref={picker}
        documents={documents}
        picked={picked}
        onPick={pick}
        file={file}
        onFiles={takeFiles}
        refusal={refusal}
      />
      {children}
      <div className="dock">
        {error !== null && (
          <div className="start-problem">
            <ProblemPanel
              error={error}
              onRetry={() => {
                void start();
              }}
            />
          </div>
        )}
        {running ? (
          <Going
            run={running}
            title={
              documents.data?.find(({ id }) => id === running.documentId)?.title ??
              running.documentId
            }
          />
        ) : (
          <div className={phase === "idle" ? "bar" : "bar bar-busy"}>
            <p>
              <b>{title ?? "No document yet"}</b>
              <span>{title === undefined ? "Choose one to start." : noteOn(document)}</span>
            </p>
            <button
              type="submit"
              className="btn btn-honey"
              disabled={phase !== "idle" || title === undefined}
            >
              {PHASE_TEXT[phase]}
            </button>
            {phase !== "idle" && <Bee className="bar-bee" />}
          </div>
        )}
      </div>
    </form>
  );
}
