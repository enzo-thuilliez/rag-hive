import { describe, expect, it } from "vitest";
import { hexLayout } from "./hexLayout";

describe("hexLayout", () => {
  it.each([
    [48, 1000, 80],
    [48, 328, 58],
    [7, 328, 58],
    [2, 100, 80],
    [1, 700, 80],
  ])("keeps %i cells inside a width of %i", (count, width, target) => {
    const { cells, cellWidth, cellHeight, height } = hexLayout(count, width, target);
    expect(cells).toHaveLength(count);
    for (const { x, y } of cells) {
      expect(x).toBeGreaterThanOrEqual(-0.01);
      expect(x + cellWidth).toBeLessThanOrEqual(width + 0.01);
      expect(y + cellHeight).toBeLessThanOrEqual(height + 0.01);
    }
  });

  it("is empty without cells or width", () => {
    expect(hexLayout(0, 500, 80).cells).toEqual([]);
    expect(hexLayout(5, 0, 80).cells).toEqual([]);
  });
});
