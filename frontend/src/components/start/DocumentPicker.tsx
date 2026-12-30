import { useState, type Ref } from "react";
import type { DocumentItem } from "../../api/client";
import { pageImageUrl } from "../../api/questions";
import { CopyCommand } from "../CopyCommand";
import { ProblemPanel } from "../ProblemPanel";
import type { Loaded } from "./useLoad";

/** Value of the choice for a PDF of the person's own. */
export const OWN_PDF = "";

function pagesOf({ pages }: DocumentItem): string {
  return pages === null ? "" : `${String(pages)} ${pages === 1 ? "page" : "pages"}`;
}

function questionsOf({ goldenQuestions: count }: DocumentItem): string {
  if (count === 0) return "questions written by the local LLM";
  return `${String(count)} reviewed ${count === 1 ? "question" : "questions"}`;
}

function sizeOf(file: File): string {
  const megabytes = file.size / 1e6;
  return megabytes < 0.1 ? "Less than 0.1 MB" : `${megabytes.toFixed(1)} MB`;
}

/** The first page of a document, once it has come. */
function Cover({ id }: { id: string }) {
  const [shown, setShown] = useState(false);
  return (
    <span className="doc-cover" aria-hidden="true">
      <img
        src={pageImageUrl(id, 1)}
        alt=""
        loading="lazy"
        decoding="async"
        data-shown={shown}
        onLoad={() => {
          setShown(true);
        }}
      />
    </span>
  );
}

interface DocProps {
  value: string;
  title: string;
  note: string;
  checked: boolean;
  onPick: (value: string) => void;
}

function Doc({ value, title, note, checked, onPick }: DocProps) {
  return (
    <label className="doc">
      <input
        type="radio"
        name="document"
        value={value}
        checked={checked}
        onChange={() => {
          onPick(value);
        }}
      />
      {value === OWN_PDF ? <span className="doc-cover" aria-hidden="true" /> : <Cover id={value} />}
      <span className="doc-text">
        <b>{title}</b> <span>{note}</span>
      </span>
      <i className="doc-mark" aria-hidden="true" />
    </label>
  );
}

/** Documents of the library whose PDF isn't on this machine, and how to get them. */
function Absent({ documents }: { documents: DocumentItem[] }) {
  const count = documents.length;
  if (count === 0) return null;
  return (
    <details className="docs-absent">
      <summary>
        {count} more {count === 1 ? "document" : "documents"}, not downloaded yet
      </summary>
      <p>Run this in the repository to download the library, then reload the page.</p>
      <CopyCommand command="make corpus" />
      <ul>
        {documents.map((document) => (
          <li key={document.id}>
            {document.title} <span>{pagesOf(document)}</span>
          </li>
        ))}
      </ul>
    </details>
  );
}

interface DocumentPickerProps {
  documents: Loaded<DocumentItem[]>;
  picked: string;
  onPick: (value: string) => void;
  /** The person's own PDF, once chosen. */
  file: File | null;
  onFiles: (files: File[]) => void;
  /** Why the last file wasn't taken. */
  refusal: string | null;
  /** Scrolled to when a file is dropped from elsewhere on the page. */
  ref?: Ref<HTMLFieldSetElement>;
}

/** The documents to benchmark: those of the library, and any PDF. */
export function DocumentPicker(props: DocumentPickerProps) {
  const { documents, picked, onPick, file, onFiles, refusal, ref } = props;
  const found = documents.data;
  const ready = found?.filter((document) => document.ready) ?? [];
  return (
    <fieldset className="docs" ref={ref}>
      <legend>Document</legend>
      <div className="docs-plate">
        {(file !== null || ready.length > 0) && (
          <div className="docs-list">
            {file && (
              <Doc
                value={OWN_PDF}
                title={file.name}
                note={`${sizeOf(file)}, sent to your own backend when you start`}
                checked={picked === OWN_PDF}
                onPick={onPick}
              />
            )}
            {ready.map((document) => (
              <Doc
                key={document.id}
                value={document.id}
                title={document.title}
                note={[pagesOf(document), questionsOf(document)].filter(Boolean).join(", ")}
                checked={picked === document.id}
                onPick={onPick}
              />
            ))}
          </div>
        )}
        {found === null && documents.error === null && (
          <div className="docs-list docs-ghost" role="status">
            <span className="sr-only">Loading the documents</span>
            {[82, 58, 70].map((width) => (
              <span key={width} className="doc" aria-hidden="true">
                <span className="doc-cover" />
                <span className="doc-text">
                  <i className="ghost" style={{ width: `${String(width)}%` }} />
                  <i className="ghost" style={{ width: `${String(width / 2)}%` }} />
                </span>
              </span>
            ))}
          </div>
        )}
        {found === null && documents.error !== null && (
          <ProblemPanel error={documents.error} onRetry={documents.reload} />
        )}
        <label className="docs-own">
          <input
            type="file"
            accept="application/pdf,.pdf"
            onChange={(event) => {
              const files = Array.from(event.target.files ?? []);
              // Else choosing the same file twice changes nothing.
              event.target.value = "";
              if (files.length > 0) onFiles(files);
            }}
          />
          <i aria-hidden="true" />
          <span>
            <b>{file ? "Your PDF: choose another" : "Your PDF: choose a file"}</b>{" "}
            <span className="docs-drop">or drop it anywhere on this page</span>
          </span>
        </label>
        {refusal !== null && (
          <p className="docs-refusal" role="alert">
            {refusal}
          </p>
        )}
        {found !== null && <Absent documents={found.filter((document) => !document.ready)} />}
      </div>
    </fieldset>
  );
}
