import { describe, expect, it } from "vitest";
import { DEMO_GRAPH } from "../../demo/demoRun";
import { centre, hiveLayout } from "./hiveLayout";

describe("hiveLayout", () => {
  it.each([
    [0, 288],
    [48, 343],
    [6, 706],
    [48, 1000],
    [2, 1424],
  ])("keeps %i workers and the agents inside a stage of %i, without overlap", (count, width) => {
    const { agents, workers, height, channels } = hiveLayout(DEMO_GRAPH, count, width);
    const all = [...agents.values(), ...workers];
    expect(all).toHaveLength(count + 5);
    expect(channels).toHaveLength(5);
    for (const [index, cell] of all.entries()) {
      expect(cell.x).toBeGreaterThanOrEqual(-0.01);
      expect(cell.x + cell.width).toBeLessThanOrEqual(width + 0.01);
      expect(cell.y + cell.height).toBeLessThanOrEqual(height + 0.01);
      for (const other of all.slice(index + 1)) {
        const [a, b] = [centre(cell), centre(other)];
        const apart = Math.hypot(a.x - b.x, a.y - b.y);
        expect(apart).toBeGreaterThan((cell.width + other.width) / 2);
      }
    }
  });

  it("runs from left to right on wide stages and top to bottom on narrow ones", () => {
    const wide = hiveLayout(DEMO_GRAPH, 6, 1000);
    expect(wide.agents.get("profiler")?.x).toBeLessThan(wide.agents.get("judge")?.x ?? 0);
    const narrow = hiveLayout(DEMO_GRAPH, 6, 343);
    expect(narrow.agents.get("profiler")?.y).toBeLessThan(narrow.agents.get("judge")?.y ?? 0);
  });
});
