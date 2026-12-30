import { useState, type CSSProperties } from "react";
import { ripple } from "../../comb/scene";
import { PARTS, type Part } from "../../lib/grid";
import { Bee } from "../Bee";
import { CopyCommand } from "../CopyCommand";
import { howToGet } from "./howToGet";
import { Ticker } from "./Ticker";

/** One frame of the hive. */
export interface Frame {
  name: string;
  /** What it does, empty when nobody says. */
  summary: string;
  /** Why it can't run here, `null` if it can. */
  missing: string | null;
}

/** The frames of each box. */
export type Boxes = Record<Part, readonly Frame[]>;

const BOX_TEXT: Record<Part, { title: string; text: string }> = {
  parser: { title: "Parse", text: "Get the text out" },
  chunker: { title: "Chunk", text: "Cut it into passages" },
  embedder: { title: "Embed", text: "Turn passages into numbers" },
  retriever: { title: "Retrieve", text: "Find the right passage" },
  reranker: { title: "Rerank", text: "Check the order twice. Optional" },
};

/** Widths of the blank frames shown while the components load, in `em`. */
const GHOSTS: Record<Part, readonly number[]> = {
  parser: [6, 7, 5],
  chunker: [5, 8, 6, 7, 5],
  embedder: [10],
  retriever: [5, 6, 5],
  reranker: [8],
};

interface NoteProps {
  id: string;
  part: Part;
  frame: Frame;
  boxes: Boxes;
  onCheck: () => void;
  checking: boolean;
}

/** Opens in a box under the frame that was asked for: why it can't run, or can't leave. */
function Note({ id, part, frame, boxes, onCheck, checking }: NoteProps) {
  const [checked, setChecked] = useState(false);
  if (frame.missing === null) {
    const others = boxes[part].some(({ name, missing }) => name !== frame.name && missing === null);
    const { title } = BOX_TEXT[part];
    return (
      <p className="hive-note" id={id} role="status">
        <b>{frame.name} has to stay.</b>{" "}
        {others
          ? `${title} needs one frame at least. Switch another one on first.`
          : `${title} needs one frame, and no other can run here yet.`}
      </p>
    );
  }
  const { text, command } = howToGet(frame.missing, boxes.embedder[0]?.missing ?? null);
  return (
    <div className="hive-note" id={id}>
      <p>
        <b>{frame.name} can&apos;t run here yet.</b> {text}
      </p>
      {command !== null && <CopyCommand command={command} />}
      <p>
        <button
          type="button"
          className="hive-check"
          disabled={checking}
          onClick={() => {
            setChecked(true);
            onCheck();
          }}
        >
          {checking ? "Checking" : "Done, check again"}
        </button>{" "}
        <span role="status">{checked && !checking ? "Still missing." : ""}</span>
      </p>
    </div>
  );
}

interface HiveProps {
  /** `null` while they load. */
  boxes: Boxes | null;
  /** Names switched on, by box. */
  chosen: Record<Part, readonly string[]>;
  /** How many pipelines they make. */
  count: number;
  onToggle: (part: Part, name: string) => void;
  /** Called with the frame pointed at, `null` when none is. */
  onFocus: (name: string | null) => void;
  /** Look again for what can run. */
  onCheck: () => void;
  checking: boolean;
}

/** The hive: a stack of boxes, one per choice of a pipeline, with a frame per component. */
export function Hive({ boxes, chosen, count, onToggle, onFocus, onCheck, checking }: HiveProps) {
  const [open, setOpen] = useState<{ part: Part; name: string } | null>(null);
  const [told, setTold] = useState<Frame | null>(null);
  const parts = PARTS.filter((part) => boxes === null || boxes[part].length > 0);

  const press = (part: Part, frame: Frame, button: HTMLElement) => {
    const { name, missing } = frame;
    const on = chosen[part].includes(name);
    const stays = part !== "reranker" && on && chosen[part].length === 1;
    setTold(frame);
    if (missing !== null || stays) {
      const again = open?.part === part && open.name === name;
      setOpen(again && missing !== null ? null : { part, name });
      return;
    }
    setOpen(null);
    onToggle(part, name);
    const { left, top, width, height } = button.getBoundingClientRect();
    ripple(left + width / 2, top + height / 2);
  };

  return (
    <section className="hive" aria-label="What to compare">
      <div className="hive-roof">
        <p>
          {boxes === null ? (
            <i className="ghost" style={{ width: "6em" }} />
          ) : (
            <>
              <Ticker value={count} /> {count === 1 ? "pipeline" : "pipelines"}
            </>
          )}
        </p>
        <Bee />
      </div>
      {parts.map((part) => (
        <fieldset key={part} className={`hive-box hive-${part}`} aria-busy={boxes === null}>
          <legend>
            <b>{BOX_TEXT[part].title}</b> <span>{BOX_TEXT[part].text}</span>
          </legend>
          <div className="hive-frames">
            {boxes === null &&
              GHOSTS[part].map((width, index) => (
                <i key={index} className="ghost" style={{ width: `${String(width)}em` }} />
              ))}
            {boxes?.[part].map((frame) => {
              const { name, summary, missing } = frame;
              const on = chosen[part].includes(name);
              const stays = part !== "reranker" && on && chosen[part].length === 1;
              const opened = open?.part === part && open.name === name;
              const show = () => {
                setTold(frame);
                onFocus(on ? name : null);
              };
              return (
                <button
                  key={name}
                  type="button"
                  className={missing === null ? "frame" : "frame frame-missing"}
                  style={{ "--turn": PARTS.indexOf(part) } as CSSProperties}
                  aria-pressed={missing === null ? on : undefined}
                  aria-disabled={stays}
                  aria-expanded={missing === null ? undefined : opened}
                  aria-describedby={opened ? `note-${part}` : undefined}
                  aria-description={summary === "" ? undefined : summary}
                  onClick={(event) => {
                    press(part, frame, event.currentTarget);
                  }}
                  onPointerEnter={show}
                  onFocus={show}
                  onPointerLeave={() => {
                    onFocus(null);
                  }}
                  onBlur={() => {
                    onFocus(null);
                  }}
                >
                  <i className="frame-honey" aria-hidden="true" />
                  <span>{name}</span>
                  {missing !== null && <span className="sr-only">, can&apos;t run here yet</span>}
                </button>
              );
            })}
          </div>
          {boxes?.[part]
            .filter(({ name }) => open?.part === part && open.name === name)
            .map((frame) => (
              <Note
                key={frame.name}
                id={`note-${part}`}
                part={part}
                frame={frame}
                boxes={boxes}
                onCheck={onCheck}
                checking={checking}
              />
            ))}
        </fieldset>
      ))}
      <div className="hive-floor">
        <p aria-hidden="true">
          {told && told.summary !== "" ? (
            <>
              <b>{told.name}</b> {told.summary}
            </>
          ) : (
            "Press a frame to switch it on or off. Each pipeline takes one per box."
          )}
        </p>
      </div>
    </section>
  );
}
