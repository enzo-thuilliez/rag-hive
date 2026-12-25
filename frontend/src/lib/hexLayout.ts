/** Honeycomb geometry: pointy-top hexagons in offset rows. */

/** Width of a pointy-top hexagon divided by its height. */
const HEX_RATIO = Math.sqrt(3) / 2;

/** Where one cell goes, in pixels from the comb's top left corner. */
export interface HexCell {
  x: number;
  y: number;
}

/** A laid-out comb. */
export interface HexLayout {
  cells: HexCell[];
  cellWidth: number;
  cellHeight: number;
  height: number;
}

/**
 * Fit `count` cells into `width`, with cells as close to `target` pixels wide as the row allows.
 * Odd rows shift by half a cell and hold one cell fewer, so both edges stay inside `width`.
 */
export function hexLayout(count: number, width: number, target: number, gap = 5): HexLayout {
  if (count <= 0 || width <= 0) return { cells: [], cellWidth: 0, cellHeight: 0, height: 0 };
  const fitting = Math.max(2, Math.round((width + gap) / (target + gap)));
  const columns = Math.min(fitting, count);
  const cellWidth = Math.min((width + gap) / columns - gap, target * 1.35);
  const cellHeight = cellWidth / HEX_RATIO;
  const step = cellWidth + gap;
  const rowStep = cellHeight * 0.75 + gap * HEX_RATIO;
  const left = (width - (columns * step - gap)) / 2;

  const cells: HexCell[] = [];
  for (let row = 0; cells.length < count; row += 1) {
    const odd = row % 2 === 1;
    const capacity = odd ? Math.max(1, columns - 1) : columns;
    for (let column = 0; column < capacity && cells.length < count; column += 1) {
      cells.push({ x: left + column * step + (odd ? step / 2 : 0), y: row * rowStep });
    }
  }
  const lastY = cells.at(-1)?.y ?? 0;
  return { cells, cellWidth, cellHeight, height: lastY + cellHeight };
}
