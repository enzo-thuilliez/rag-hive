import { memo, useState, type KeyboardEvent, type PointerEvent } from "react";

/** Distance between two cells of a row, and between two rows. */
const STEP = 18;
const ROW = 15.6;
const RADIUS = 9.2;

/** Rows of cells: enough for the map to stay readable in a column of the ranking. */
const rowsFor = (count: number) => (count <= 16 ? 1 : count <= 60 ? 2 : 3);

/** A hexagon around a point, as SVG path data. */
function hexagon(x: number, y: number, radius: number): string {
  const side = (radius * Math.sqrt(3)) / 2;
  const half = radius / 2;
  const at = (dx: number, dy: number) => `${(x + dx).toFixed(1)} ${(y + dy).toFixed(1)}`;
  return `M${at(0, -radius)}L${at(side, -half)}L${at(side, half)}L${at(0, radius)}L${at(-side, half)}L${at(-side, -half)}Z`;
}

/** Middle of a cell. Questions run left to right, zigzagging between the rows. */
function middle(index: number, rows: number): [x: number, y: number] {
  const row = index % rows;
  return [
    Math.floor(index / rows) * STEP + STEP / 2 + (row % 2 === 1 ? STEP / 2 : 0),
    row * ROW + RADIUS + 1,
  ];
}

interface CellsProps {
  values: readonly number[];
  /** Whether each question counts under the current filter. */
  counted: readonly boolean[];
}

const Cells = memo(function Cells({ values, counted }: CellsProps) {
  const rows = rowsFor(values.length);
  return values.map((value, index) => {
    const [x, y] = middle(index, rows);
    const level = value === 1 ? "first" : value > 0 ? "found" : "missed";
    return (
      <g key={index} className={`miss-${level}`} opacity={counted[index] === true ? 1 : 0.18}>
        <path d={hexagon(x, y, RADIUS - (level === "first" ? 0.6 : 1.4))} />
        {level === "found" && <path className="miss-core" d={hexagon(x, y, 4.4)} />}
      </g>
    );
  });
});

interface MissMapProps extends CellsProps {
  /** What the map shows, for assistive tech. */
  label: string;
  /** Question pointed at, in any row. */
  hovered: number | null;
  onHover: (question: number | null) => void;
  /** Says how this pipeline did on a question. */
  describe: (question: number) => string;
  /** Opens a question, when it has a page. */
  onOpen?: ((question: number) => void) | undefined;
}

/** A small comb with one cell per question: full, half full or empty. */
export function MissMap(props: MissMapProps) {
  const { values, counted, label, hovered, onHover, describe, onOpen } = props;
  const [active, setActive] = useState(false);
  const rows = rowsFor(values.length);
  const width = Math.ceil(values.length / rows) * STEP + (rows > 1 ? STEP / 2 : 0);
  const height = (rows - 1) * ROW + (RADIUS + 1) * 2;
  const at = hovered === null ? null : middle(hovered, rows);
  const share = at ? (100 * at[0]) / width : 0;

  const nearest = ({ currentTarget, clientX, clientY }: PointerEvent<HTMLElement>): number => {
    const box = currentTarget.getBoundingClientRect();
    const x = ((clientX - box.left) / box.width) * width;
    const y = ((clientY - box.top) / box.height) * height;
    const gap = (index: number) => {
      const [cx, cy] = middle(index, rows);
      return Math.hypot(cx - x, cy - y);
    };
    return values.reduce((best, _, index) => (gap(index) < gap(best) ? index : best), 0);
  };
  const point = (event: PointerEvent<HTMLElement>) => {
    setActive(true);
    onHover(nearest(event));
  };
  const leave = () => {
    setActive(false);
    onHover(null);
  };
  const onKeyDown = (event: KeyboardEvent) => {
    const last = values.length - 1;
    const from = hovered ?? 0;
    const moves: Record<string, number> = {
      ArrowRight: Math.min(last, from + 1),
      ArrowUp: Math.min(last, from + 1),
      ArrowLeft: Math.max(0, from - 1),
      ArrowDown: Math.max(0, from - 1),
      Home: 0,
      End: last,
    };
    const next = moves[event.key];
    if (next !== undefined) {
      event.preventDefault();
      setActive(true);
      onHover(next);
    } else if (event.key === "Enter") onOpen?.(from);
  };

  return (
    <div className="misses">
      <div className="misses-frame" style={{ width }}>
        <div
          className="misses-map"
          role="slider"
          tabIndex={0}
          aria-label={label}
          aria-valuemin={1}
          aria-valuemax={values.length}
          aria-valuenow={(hovered ?? 0) + 1}
          aria-valuetext={describe(hovered ?? 0)}
          style={{ cursor: onOpen ? "pointer" : undefined }}
          onKeyDown={onKeyDown}
          onFocus={(event) => {
            if (!event.currentTarget.matches(":focus-visible")) return;
            setActive(true);
            onHover(hovered ?? 0);
          }}
          onBlur={leave}
          onPointerMove={point}
          onPointerDown={point}
          onPointerUp={(event) => {
            // A finger can't aim at a cell without seeing which one it got: it only points.
            if (event.pointerType === "mouse" && event.button === 0) onOpen?.(nearest(event));
          }}
          onPointerLeave={({ pointerType }) => {
            if (pointerType === "mouse") leave();
          }}
        >
          <svg viewBox={`0 0 ${String(width)} ${String(height)}`} aria-hidden="true">
            <Cells values={values} counted={counted} />
            {at && <path className="misses-hover" d={hexagon(at[0], at[1], RADIUS + 0.6)} />}
          </svg>
        </div>
        {active && hovered !== null && (
          <p
            className="misses-tip"
            style={{ left: `${String(share)}%`, translate: `-${String(share)}% 0` }}
            aria-hidden="true"
          >
            {describe(hovered)}
          </p>
        )}
      </div>
    </div>
  );
}

/** Which cell is which. */
export function MissLegend({ partial }: { partial: boolean }) {
  const levels = [
    ["first", "full score"],
    ...(partial ? ([["found", "partial score"]] as const) : []),
    ["missed", "missed"],
  ] as const;
  return (
    <ul className="miss-legend" aria-label="One cell per question">
      {levels.map(([level, text]) => (
        <li key={level}>
          <svg viewBox="0 0 20 22" aria-hidden="true">
            <g className={`miss-${level}`}>
              <path d={hexagon(10, 11, level === "first" ? 9 : 8.4)} />
              {level === "found" && <path className="miss-core" d={hexagon(10, 11, 4.6)} />}
            </g>
          </svg>
          {text}
        </li>
      ))}
    </ul>
  );
}
