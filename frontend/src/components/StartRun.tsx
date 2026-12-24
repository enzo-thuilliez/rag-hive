import { useEffect, useState } from "react";
import { useNavigate } from "react-router";
import {
  getDocuments,
  startRun,
  uploadDocument,
  type ChosenComponents,
  type DocumentItem,
} from "../api/client";

/** Value of the picker's option for a PDF of the person's own. */
const OWN_PDF = "";

function noteOn(document: DocumentItem | undefined): string {
  const pages = document?.pages == null ? "" : `${String(document.pages)} pages. `;
  return document && document.goldenQuestions > 0
    ? `${pages}Scored on its ${String(document.goldenQuestions)} reviewed questions.`
    : `${pages}The local LLM writes the questions, so Ollama must be running.`;
}

function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

/** Pick a corpus document or a PDF, start the workflow on it with the chosen components, and open its live map. */
export function StartRun({ components }: { components: ChosenComponents | null }) {
  const navigate = useNavigate();
  const [documents, setDocuments] = useState<DocumentItem[]>([]);
  const [picked, setPicked] = useState(OWN_PDF);
  const [file, setFile] = useState<File | null>(null);
  const [dragging, setDragging] = useState(false);
  const [starting, setStarting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const controller = new AbortController();
    getDocuments(controller.signal).then(
      (found) => {
        setDocuments(found);
        setPicked(found.find(({ ready }) => ready)?.id ?? OWN_PDF);
      },
      (reason: unknown) => {
        if (!controller.signal.aborted) setError(messageOf(reason));
      },
    );
    return () => {
      controller.abort();
    };
  }, []);

  const start = async () => {
    setStarting(true);
    setError(null);
    try {
      const id = picked === OWN_PDF && file ? (await uploadDocument(file)).documentId : picked;
      const { runId } = await startRun(id, components);
      await navigate(`/runs/${encodeURIComponent(runId)}/map`);
    } catch (reason) {
      setError(messageOf(reason));
      setStarting(false);
    }
  };

  return (
    <form
      className={dragging ? "start start-drag" : "start"}
      onSubmit={(event) => {
        event.preventDefault();
        void start();
      }}
      onDragOver={(event) => {
        event.preventDefault();
        setDragging(true);
      }}
      onDragLeave={() => {
        setDragging(false);
      }}
      onDrop={(event) => {
        event.preventDefault();
        setDragging(false);
        const dropped = event.dataTransfer.files[0];
        if (!dropped) return;
        setPicked(OWN_PDF);
        setFile(dropped);
      }}
    >
      <label>
        Document
        <select
          value={picked}
          onChange={(event) => {
            setPicked(event.target.value);
          }}
        >
          {documents.map((document) => (
            <option key={document.id} value={document.id} disabled={!document.ready}>
              {document.ready ? document.title : `${document.title} (not downloaded)`}
            </option>
          ))}
          <option value={OWN_PDF}>A PDF of mine</option>
        </select>
      </label>
      {picked === OWN_PDF && (
        <label>
          {file ? `Your PDF: ${file.name}` : "Your PDF, or drop it here"}
          <input
            type="file"
            accept="application/pdf"
            onChange={(event) => {
              setFile(event.target.files?.[0] ?? null);
            }}
          />
        </label>
      )}
      {error !== null && (
        <p className="start-error" role="alert">
          {error}
        </p>
      )}
      <button
        type="submit"
        className="cta"
        disabled={starting || (picked === OWN_PDF && file === null)}
      >
        {starting ? "Starting" : "Start the run"}
      </button>
      <p className="start-note">{noteOn(documents.find(({ id }) => id === picked))}</p>
    </form>
  );
}
