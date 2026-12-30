// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router";
import { afterEach, expect, it } from "vitest";
import type { RunItem } from "../api/runs";
import { RunList } from "./RunList";

function show(runs: RunItem[]) {
  return render(<RunList runs={runs} titles={new Map([["document-a", "Bulletin"]])} />, {
    wrapper: MemoryRouter,
  });
}

function run(runId: string, status: RunItem["status"]): RunItem {
  return { runId, documentId: `document-${runId}`, startedAt: "2026-12-24T10:00:00Z", status };
}

afterEach(() => {
  cleanup();
});

it("opens the results of a finished run, and the map of the others", () => {
  show([run("a", "finished"), run("b", "running"), run("c", "failed")]);

  screen.getByText("Your runs");

  const links = screen.getAllByRole("link").map((link) => link.getAttribute("href"));
  expect(links).toEqual(["/runs/a/results", "/runs/b/map", "/runs/c/map"]);
  expect(screen.getByText("Failed")).toBeDefined();
  expect(screen.getByText("Bulletin")).toBeDefined();
  expect(screen.getByText("document-b")).toBeDefined();
});

it("shows the latest runs first, and the others on demand", () => {
  show(["1", "2", "3", "4", "5", "6"].map((id) => run(id, "finished")));

  fireEvent.click(screen.getByRole("button", { name: "Show all 6 runs" }));

  expect(screen.getAllByRole("link")).toHaveLength(6);
  expect(screen.queryByRole("button")).toBeNull();
});

it("tells a newcomer what will be here", () => {
  show([]);

  expect(screen.getByText("The first cell is waiting.")).toBeDefined();
  expect(screen.getByRole("link").getAttribute("href")).toBe("/runs/demo/map");
});
