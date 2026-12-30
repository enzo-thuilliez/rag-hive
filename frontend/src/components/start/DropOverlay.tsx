import { Bee } from "../Bee";
import type { Drag } from "./useFileDrop";

/** Covers the window while a file hovers over it: one big cell, open for a PDF. */
export function DropOverlay({ drag }: { drag: Drag }) {
  if (drag === null) return null;
  return (
    <div className={`drop drop-${drag}`} aria-hidden="true">
      <div className="drop-cell">
        <div className="drop-hole">
          <Bee />
          <strong>{drag === "pdf" ? "Drop it in the hive" : "The hive only reads PDFs"}</strong>
          <span>
            {drag === "pdf" ? "Nothing starts until you say so" : "This looks like another file"}
          </span>
        </div>
      </div>
    </div>
  );
}
