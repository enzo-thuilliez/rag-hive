import { useCallback, useEffect, useRef, useState, type CSSProperties } from "react";
import { FindIcon } from "../shell/icons";
import type { RunProgress } from "../shell/runProgress";
import { PaletteBody, type Lists } from "./PaletteBody";

interface PaletteProps {
  /** The run that Live map and Results lead to. */
  shown: string;
  /** How far the run going on is. */
  progress: RunProgress | null;
}

/** Where the last opening came from. Each one starts afresh. */
interface Opening {
  turn: number;
  x: number;
  y: number;
  /** By touch: the on-screen keyboard would hide the list, so it waits for a tap on the field. */
  touch: boolean;
}

/** The command palette and the button that opens it: go anywhere, or do something, by typing. */
export function Palette({ shown, progress }: PaletteProps) {
  const [opening, setOpening] = useState<Opening | null>(null);
  // Kept from one opening to the next, so the lists are there at once while they are asked again.
  const [lists, setLists] = useState<Lists>({ runs: [], documents: [], reviews: [] });
  const dialog = useRef<HTMLDialogElement>(null);
  const byTouch = useRef(false);
  const turn = opening?.turn;

  const close = useCallback(() => {
    dialog.current?.close();
  }, []);

  useEffect(() => {
    if (turn === undefined || !dialog.current || dialog.current.open) return;
    dialog.current.showModal();
    (dialog.current.querySelector<HTMLElement>("[data-first]") ?? dialog.current).focus();
  }, [turn]);

  return (
    <>
      <button
        type="button"
        className="find"
        aria-haspopup="dialog"
        onPointerDown={(event) => {
          byTouch.current = event.pointerType === "touch";
        }}
        onClick={(event) => {
          const box = event.currentTarget.getBoundingClientRect();
          const touch = byTouch.current;
          byTouch.current = false;
          setOpening((last) => ({
            turn: (last?.turn ?? 0) + 1,
            x: box.x + box.width / 2,
            y: box.y + box.height / 2,
            touch,
          }));
        }}
      >
        <FindIcon />
        Find
      </button>
      <dialog
        ref={dialog}
        className="palette"
        aria-label="Command palette"
        tabIndex={-1}
        style={
          {
            "--x": `${String(opening?.x ?? 0)}px`,
            "--y": `${String(opening?.y ?? 0)}px`,
          } as CSSProperties
        }
        onKeyDown={(event) => {
          // Keys pressed here never reach the page behind.
          event.stopPropagation();
        }}
        onClick={(event) => {
          if (event.target === event.currentTarget) close();
        }}
      >
        {opening && (
          <PaletteBody
            key={opening.turn}
            typing={!opening.touch}
            lists={lists}
            onLists={setLists}
            shown={shown}
            progress={progress}
            onClose={close}
          />
        )}
      </dialog>
    </>
  );
}
