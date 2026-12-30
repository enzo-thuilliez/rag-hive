// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter, useLocation } from "react-router";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { Palette } from "./Palette";

const RUNS = [
  { runId: "r2", documentId: "ecb", startedAt: new Date().toISOString(), status: "running" },
  { runId: "r1", documentId: "ecb", startedAt: "2026-12-24T10:00:00Z", status: "finished" },
];
const DOCUMENTS = [
  { id: "ecb", title: "ECB Bulletin", pages: 157, ready: true, goldenQuestions: 0 },
  { id: "msci", title: "MSCI Method", pages: 191, ready: false, goldenQuestions: 0 },
];
const REVIEWS = [
  { id: "ecb", title: "ECB Bulletin", ready: true, undecided: 85, accepted: 0, rejected: 0 },
];

let calls: string[] = [];
let down = false;

beforeEach(() => {
  calls = [];
  down = false;
  // jsdom has no modal dialogs.
  HTMLDialogElement.prototype.showModal = function () {
    this.open = true;
  };
  HTMLDialogElement.prototype.close = function () {
    this.open = false;
  };
  Element.prototype.scrollTo = vi.fn();
  vi.stubGlobal("fetch", (url: string, init: RequestInit = {}) => {
    calls.push(`${init.method ?? "GET"} ${url}`);
    if (down) return Promise.resolve(new Response(null, { status: 502 }));
    return Promise.resolve(
      Response.json({ runs: RUNS, documents: url.endsWith("reviews") ? REVIEWS : DOCUMENTS }),
    );
  });
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

function Address() {
  const { pathname, search } = useLocation();
  return <output>{pathname + search}</output>;
}
function open() {
  render(
    <MemoryRouter>
      <Palette shown="r2" progress={{ done: 3, doing: "1 of 6 pipelines tested" }} />
      <Address />
    </MemoryRouter>,
  );
  expect(calls).toEqual([]);
  fireEvent.click(screen.getByRole("button", { name: "Find" }));
}
const field = () => screen.getByRole<HTMLInputElement>("textbox");
const type = (value: string) => fireEvent.change(field(), { target: { value } });
const address = () => document.querySelector("output")?.textContent;
const isOpen = () => document.querySelector("dialog")?.open;

it("asks for the lists only once opened, with the field ready", async () => {
  open();
  expect(document.activeElement).toBe(field());
  await screen.findByRole("button", { name: /ECB Bulletin Running, step 4 of 6, started/ });
  expect(calls).toHaveLength(3);
});

it("opens the first result with Enter", async () => {
  open();
  await screen.findByText("Benchmark ECB Bulletin");
  type("review ecb");
  fireEvent.submit(screen.getByRole("search"));
  expect(address()).toBe("/review/ecb");
  expect(isOpen()).toBe(false);
});

it("starts a document that is there, and says how to get one that isn't", async () => {
  open();
  await screen.findByText("Benchmark ECB Bulletin");
  expect(screen.queryByText("MSCI Method")).toBeNull();
  type("msci");
  expect(screen.getByText("Not downloaded. Copies make corpus")).toBeDefined();
  type("benchmark ecb");
  fireEvent.click(screen.getByRole("button", { name: /157 pages/ }));
  expect(address()).toBe("/?document=ecb");
});

it("asks before it cancels the run", async () => {
  open();
  fireEvent.click(await screen.findByRole("button", { name: /Cancel the run/ }));
  expect(document.activeElement?.textContent).toBe("Keep it going");
  expect(calls).not.toContain("POST /api/runs/r2/cancel");
  fireEvent.click(screen.getByRole("button", { name: "Cancel the run" }));
  await vi.waitFor(() => {
    expect(isOpen()).toBe(false);
  });
  expect(calls).toContain("POST /api/runs/r2/cancel");
});

it("still goes to pages when the backend is down, and says what is missing", async () => {
  down = true;
  open();
  await screen.findByRole("alert");
  type("zzz");
  expect(screen.getByText(/Nothing matches/)).toBeDefined();
  type("results");
  fireEvent.submit(screen.getByRole("search"));
  expect(address()).toBe("/runs/r2/results");
});
