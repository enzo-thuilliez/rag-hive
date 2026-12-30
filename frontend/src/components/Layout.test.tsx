// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { lazy } from "react";
import { MemoryRouter, Route, Routes } from "react-router";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import type { RunItem } from "../api/runs";
import { BackendProvider } from "../backend/BackendProvider";
import { dismiss, getToasts } from "../toasts/store";
import { Layout } from "./Layout";

let up = false;
let runs: RunItem[] = [];

beforeEach(() => {
  vi.useFakeTimers();
  up = false;
  runs = [];
  vi.stubGlobal(
    "EventSource",
    class extends EventTarget {
      close = vi.fn();
    },
  );
  vi.stubGlobal("matchMedia", () => ({ matches: true, addEventListener: vi.fn() }));
  vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue(null);
  vi.stubGlobal("fetch", (url: string) =>
    Promise.resolve(
      up
        ? Response.json(url.endsWith("/health") ? { status: "ok", version: "1.0" } : { runs })
        : new Response(null, { status: 502 }),
    ),
  );
});
afterEach(() => {
  act(() => {
    for (const { id } of getToasts()) dismiss(id);
  });
  cleanup();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

/** A page whose code never arrives. */
const Late = lazy(() => new Promise<never>(() => undefined));

function show(path = "/") {
  render(
    <MemoryRouter initialEntries={[path]}>
      <BackendProvider>
        <Routes>
          <Route element={<Layout />}>
            <Route path="*" element={<input aria-label="The page" />} />
            <Route path="late" element={<Late />} />
            <Route path="runs/:runId/map" element={<p>The map</p>} />
          </Route>
        </Routes>
      </BackendProvider>
    </MemoryRouter>,
  );
}
const later = (ms: number) => act(() => vi.advanceTimersByTimeAsync(ms));

it("never flashes the launch screen when the backend is up", async () => {
  up = true;
  show();
  expect(screen.queryByText("Waking the hive")).toBeNull();
  await later(10);
  expect(screen.queryByLabelText("The page")).not.toBeNull();
});

it("waits for the backend, says how to start it, then moves on by itself", async () => {
  show();
  await later(1000);
  expect(screen.queryByText("Waking the hive")).not.toBeNull();
  expect(screen.queryByText("make dev")).toBeNull();
  await later(13_000);
  expect(screen.queryByText("make dev")).not.toBeNull();
  up = true;
  await later(1100);
  expect(screen.queryByLabelText("The page")).not.toBeNull();
});

it("lets the person look around without the backend", async () => {
  show();
  await later(1000);
  fireEvent.click(screen.getByRole("button", { name: "Look around without it" }));
  expect(screen.queryByLabelText("The page")).not.toBeNull();
});

it("shows the simulated run without waiting", async () => {
  show("/runs/demo/map");
  await later(1000);
  expect(screen.queryByText("The map")).not.toBeNull();
});

it("says when the backend is lost and when it is back, keeping the page", async () => {
  up = true;
  show();
  await later(10);
  fireEvent.change(screen.getByLabelText("The page"), { target: { value: "half written" } });
  up = false;
  await later(12_000);
  expect(screen.queryByText("The backend stopped answering.")).not.toBeNull();
  expect(screen.queryByLabelText("The page")).not.toBeNull();
  up = true;
  await later(1100);
  expect(screen.queryByText("The backend stopped answering.")).toBeNull();
  expect(screen.queryByText("The backend is back")).not.toBeNull();
  expect(screen.queryByDisplayValue("half written")).not.toBeNull();
});

it("says when a run ends on another page, but not on its own map", async () => {
  const run = { runId: "r1", documentId: "ecb", startedAt: "2026-12-30T00:00:00Z" };
  for (const [path, toasts] of [
    ["/", 1],
    ["/runs/r1/map", 0],
  ] as const) {
    up = true;
    runs = [{ ...run, status: "running" }];
    show(path);
    await later(100);
    runs = [{ ...run, status: "finished" }];
    await later(4100);
    expect(getToasts()).toHaveLength(toasts);
    act(() => {
      for (const { id } of getToasts()) dismiss(id);
    });
    cleanup();
  }
});

it("keeps the navigation while the code of a page is on its way", async () => {
  up = true;
  show("/late");
  await later(100);
  expect(screen.queryByText("Opening the page")).not.toBeNull();
  expect(screen.queryByRole("link", { name: /review/i })).not.toBeNull();
});
