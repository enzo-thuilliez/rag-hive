import type { ReviewDocument } from "../../api/reviews";
import { hexLayout } from "../../lib/hexLayout";

const WIDTH = 400;
const CELL = 24;

/** A document's questions as a small comb: full of honey, crossed out, or still empty. */
export function MiniComb({ accepted, rejected, undecided }: ReviewDocument) {
  const count = accepted + rejected + undecided;
  const { cells, cellWidth: w, cellHeight: h, height } = hexLayout(count, WIDTH, CELL, 3);
  // The layout is centred; the comb starts at the edge.
  const left = Math.min(...cells.map(({ x }) => x));
  return (
    <svg
      className="minicomb"
      viewBox={`-1 -1 ${String(WIDTH + 2)} ${String(height + 2)}`}
      aria-hidden="true"
    >
      {cells.map(({ x, y }, index) => {
        const state =
          index < accepted ? "accepted" : index < accepted + rejected ? "rejected" : "undecided";
        return (
          <g
            key={index}
            className={`mini-${state}`}
            transform={`translate(${String(x - left)} ${String(y)})`}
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
