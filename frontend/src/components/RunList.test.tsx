// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router";
import { afterEach, expect, it, vi } from "vitest";
import type { RunItem } from "../api/runs";
import { RunList } from "./RunList";

function show(runs: RunItem[]) {
  vi.stubGlobal(
    "fetch",
    vi.fn(() => Promise.resolve(Response.json({ runs }))),
  );
  return render(<RunList />, { wrapper: MemoryRouter });
}

function run(runId: string, status: RunItem["status"]): RunItem {
  return { runId, documentId: `document-${runId}`, startedAt: "2026-12-24T10:00:00Z", status };
}

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

it("opens the results of a finished run, and the map of the others", async () => {
  show([run("a", "finished"), run("b", "running"), run("c", "failed")]);

  await screen.findByText("Your runs");

  const links = screen.getAllByRole("link").map((link) => link.getAttribute("href"));
  expect(links).toEqual(["/runs/a/results", "/runs/b/map", "/runs/c/map"]);
  expect(screen.getByText("Failed")).toBeDefined();
});

it("shows the latest runs first, and the others on demand", async () => {
  show(["1", "2", "3", "4", "5", "6"].map((id) => run(id, "finished")));

  fireEvent.click(await screen.findByRole("button", { name: "Show all 6 runs" }));

  expect(screen.getAllByRole("link")).toHaveLength(6);
  expect(screen.queryByRole("button")).toBeNull();
});
