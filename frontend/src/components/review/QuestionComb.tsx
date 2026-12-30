import { useEffect, useRef, useState, type CSSProperties } from "react";
import type { ReviewQuestion } from "../../api/reviews";
import { ripple } from "../../comb/scene";
import { useWidth } from "../../hooks/useWidth";
import { hexLayout, type HexLayout } from "../../lib/hexLayout";
import { Bee } from "../Bee";

const GAP = 3;
/** Cells to try, widest first, in pixels. The last one is the smallest that can be aimed at. */
const SIZES = [56, 50, 44, 40, 36, 32, 28, 25];
/** Width of a cell big enough for a finger. */
const FINGER = 46;

/** The biggest comb of `count` cells that stays under `tallest` pixels, on two rows at least. */
function fit(count: number, width: number, tallest: number): HexLayout {
  let layout = hexLayout(count, width, SIZES[0] ?? 0, GAP);
  for (const size of SIZES) {
    const twoRows = Math.ceil((count + 1) / 2) * (size + GAP) - GAP;
    layout = hexLayout(count, Math.min(width, Math.max(twoRows, size * 3)), size, GAP);
    if (layout.height <= tallest) break;
  }
  return layout;
}

interface QuestionCombProps {
  questions: readonly ReviewQuestion[];
  currentId: string | undefined;
  onPick: (id: string) => void;
}

/** One cell per question. It fills with honey when the question is accepted. */
export function QuestionComb({ questions, currentId, onPick }: QuestionCombProps) {
  const [measure, width] = useWidth();
  const [big, setBig] = useState(false);
  const cells = useRef(new Map<string, HTMLElement>());
  const before = useRef(questions);
  const narrow = width < 560;
  const small = fit(questions.length, width, narrow ? 158 : 122);
  const layout = big ? hexLayout(questions.length, width, FINGER, GAP) : small;
  const done = questions.every(({ decision }) => decision !== "undecided");
  const current = layout.cells[questions.findIndex(({ id }) => id === currentId)];

  // The honey that lands in a cell shakes the comb behind the page.
  useEffect(() => {
    const known = new Map(before.current.map(({ id, decision }) => [id, decision]));
    before.current = questions;
    for (const { id, decision } of questions) {
      if (decision !== "accepted" || known.get(id) === "accepted") continue;
      const box = cells.current.get(id)?.getBoundingClientRect();
      if (box) ripple(box.x + box.width / 2, box.y + box.height / 2);
    }
  }, [questions]);

  return (
    <div className={`qcomb ${done ? "qcomb-done" : ""}`} ref={measure}>
      <ul style={{ height: layout.height }} aria-label="Every question">
        {questions.map(({ id, question, decision }, index) => (
          <li
            key={id}
            ref={(element) => {
              if (element) cells.current.set(id, element);
              return () => {
                cells.current.delete(id);
              };
            }}
            style={{
              width: layout.cellWidth,
              height: layout.cellHeight,
              transform: `translate(${String(layout.cells[index]?.x ?? 0)}px, ${String(layout.cells[index]?.y ?? 0)}px)`,
            }}
          >
            <button
              type="button"
              className={`cell cell-${decision}`}
              style={{ "--i": index } as CSSProperties}
              aria-current={id === currentId || undefined}
              aria-label={`Question ${String(index + 1)}, ${decision}: ${question}`}
              title={question}
              onClick={() => {
                onPick(id);
              }}
            >
              <i />
              <span>{index + 1}</span>
            </button>
          </li>
        ))}
      </ul>
      {current && (
        <span
          className="qcomb-bee"
          style={{
            transform: `translate(${String(current.x + layout.cellWidth / 2)}px, ${String(current.y)}px)`,
          }}
        >
          <Bee />
        </span>
      )}
      <p className="qcomb-key">
        <span>
          <i className="cell cell-accepted">
            <i />
          </i>
          accepted
        </span>
        <span>
          <i className="cell cell-rejected">
            <i />
          </i>
          rejected
        </span>
        <span>
          <i className="cell cell-undecided">
            <i />
          </i>
          to review
        </span>
        {small.cellWidth < 40 && (
          <button
            type="button"
            className="text-button"
            aria-pressed={big}
            onClick={() => {
              setBig(!big);
            }}
          >
            Bigger cells
          </button>
        )}
      </p>
    </div>
  );
}
