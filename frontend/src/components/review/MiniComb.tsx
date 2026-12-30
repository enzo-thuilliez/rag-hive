import type { ReviewDocument } from "../../api/reviews";
import { hexLayout } from "../../lib/hexLayout";

const CELL = 24;
const GAP = 3;
/** Columns of the widest comb: the cells are the same size in every document. */
const MOST_COLUMNS = 15;

/** A document's questions as a small comb: full of honey, crossed out, or still empty. */
export function MiniComb({ accepted, rejected, undecided }: ReviewDocument) {
  const count = accepted + rejected + undecided;
  const columns = Math.min(MOST_COLUMNS, Math.max(3, Math.ceil(Math.sqrt(count * 2.2))));
  const widthOf = (cellsWide: number) => cellsWide * (CELL + GAP) - GAP;
  const layout = hexLayout(count, widthOf(columns), CELL, GAP);
  const { cells, cellWidth: w, cellHeight: h, height } = layout;
  return (
    <svg
      className="minicomb"
      viewBox={`-1 -1 ${String(widthOf(MOST_COLUMNS) + 2)} ${String(height + 2)}`}
      aria-hidden="true"
    >
      {cells.map(({ x, y }, index) => {
        const state =
          index < accepted ? "accepted" : index < accepted + rejected ? "rejected" : "undecided";
        return (
          <g
            key={index}
            className={`mini-${state}`}
            transform={`translate(${String(x)} ${String(y)})`}
          >
            <path
              d={`M${String(w / 2)} 0 ${String(w)} ${String(h / 4)}v${String(h / 2)}L${String(w / 2)} ${String(h)} 0 ${String(h * 0.75)}v${String(-h / 2)}Z`}
            />
            {state === "rejected" && (
              <path
                className="mini-cross"
                d={`M${String(w * 0.3)} ${String(h * 0.33)}l${String(w * 0.4)} ${String(h * 0.34)}m0 ${String(-h * 0.34)}l${String(-w * 0.4)} ${String(h * 0.34)}`}
              />
            )}
          </g>
        );
      })}
    </svg>
  );
}
