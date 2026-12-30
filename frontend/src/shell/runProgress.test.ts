import { expect, it } from "vitest";
import { scriptDemoRun } from "../demo/demoRun";
import { selectionFromParams } from "../lib/grid";
import { progressOf, stepText } from "./runProgress";

const events = scriptDemoRun(selectionFromParams(new URLSearchParams())).map(({ event }) => event);

it("counts the finished steps and pipelines, and nothing else", () => {
  expect(progressOf([])).toEqual({ done: 0, doing: "reading the PDF" });
  const first = events.findIndex(({ type, agent }) => type === "result" && agent === "worker");
  const testing = progressOf(events.slice(0, first + 1));
  expect(stepText(testing)).toBe("Step 4 of 6");
  expect(testing.doing).toMatch(/^1 of \d+ pipelines tested$/);
  expect(progressOf(events).done).toBe(6);
});
