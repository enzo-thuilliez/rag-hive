import { useState, type CSSProperties } from "react";
import { NO_EMBEDDER, NO_RERANKER, PARTS, type Pipeline } from "../../lib/grid";
import { toast } from "../../toasts/store";

/** A pipeline as linked cells, one per component, with a button that copies it. */
export function Recipe({ pipeline }: { pipeline: Pipeline }) {
  const [copied, setCopied] = useState(false);
  const parts = PARTS.filter(
    (part) => pipeline[part] !== NO_EMBEDDER && pipeline[part] !== NO_RERANKER,
  );
  const copy = () => {
    const text = parts.map((part) => `${part}: ${pipeline[part]}`).join("\n");
    navigator.clipboard.writeText(text).then(
      () => {
        setCopied(true);
        window.setTimeout(() => {
          setCopied(false);
        }, 2000);
      },
      () => {
        toast({ kind: "info", title: "Couldn't copy", text: "The browser refused." });
      },
    );
  };
  return (
    <div className="recipe">
      <div className="recipe-head">
        <h2>The leader&apos;s recipe</h2>
        <button type="button" className="btn btn-line btn-small" onClick={copy}>
          {copied ? "Copied" : "Copy the recipe"}
        </button>
      </div>
      <ol
        className={parts.length > 4 ? "recipe-cells recipe-long" : "recipe-cells"}
        style={{ "--cells": parts.length } as CSSProperties}
      >
        {parts.map((part, index) => (
          <li key={part} style={{ "--i": index } as CSSProperties}>
            <span>{part}</span>
            <b key={pipeline[part]}>{pipeline[part]}</b>
          </li>
        ))}
      </ol>
    </div>
  );
}
