import { useEffect, useEffectEvent, useState } from "react";

/** What is being dragged over the window. `refused` when it is known not to be a PDF. */
export type Drag = "pdf" | "refused" | null;

/** Whether a file is a PDF, as far as its type and name tell. */
export function isPdf({ type, name }: File): boolean {
  return type === "application/pdf" || (type === "" && name.toLowerCase().endsWith(".pdf"));
}

function kindOf(transfer: DataTransfer): Drag {
  const types = Array.from(transfer.items, ({ type }) => type).filter((type) => type !== "");
  // Some systems don't tell the type before the drop.
  return types.length === 0 || types.includes("application/pdf") ? "pdf" : "refused";
}

/** Take files dropped anywhere on the window. Returns what hovers over it. */
export function useFileDrop(onFiles: (files: File[]) => void): Drag {
  const [drag, setDrag] = useState<Drag>(null);
  const take = useEffectEvent(onFiles);
  useEffect(() => {
    // Enter and leave fire for each element crossed: the window is left once they even out.
    let depth = 0;
    const transferOf = (event: DragEvent) => {
      const transfer = event.dataTransfer;
      if (!transfer?.types.includes("Files")) return null;
      event.preventDefault();
      return transfer;
    };
    const onEnter = (event: DragEvent) => {
      const transfer = transferOf(event);
      if (!transfer) return;
      depth += 1;
      setDrag(kindOf(transfer));
    };
    const onLeave = (event: DragEvent) => {
      if (!transferOf(event)) return;
      depth = Math.max(0, depth - 1);
      if (depth === 0) setDrag(null);
    };
    const onDrop = (event: DragEvent) => {
      const transfer = transferOf(event);
      depth = 0;
      setDrag(null);
      if (transfer && transfer.files.length > 0) take(Array.from(transfer.files));
    };
    window.addEventListener("dragenter", onEnter);
    window.addEventListener("dragover", transferOf);
    window.addEventListener("dragleave", onLeave);
    window.addEventListener("drop", onDrop);
    return () => {
      window.removeEventListener("dragenter", onEnter);
      window.removeEventListener("dragover", transferOf);
      window.removeEventListener("dragleave", onLeave);
      window.removeEventListener("drop", onDrop);
    };
  }, []);
  return drag;
}
