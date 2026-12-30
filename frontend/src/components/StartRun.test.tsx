// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { MemoryRouter, Route, Routes, useParams } from "react-router";
import { afterEach, expect, it, vi } from "vitest";
import { getDocuments } from "../api/client";
import { StartRun } from "./StartRun";
import { useLoad } from "./start/useLoad";

const DOCUMENTS = [
  { id: "msci", title: "MSCI", pages: 191, ready: false, goldenQuestions: 0 },
  { id: "ecb", title: "ECB Bulletin", pages: 30, ready: true, goldenQuestions: 12 },
];

const CHOSEN = { parsers: ["pypdf"], chunkers: ["fixed"], retrievers: ["bm25"], rerankers: [] };

function Map() {
  return <p>Map of {useParams().runId}</p>;
}

function Start() {
  return <StartRun documents={useLoad(getDocuments)} components={CHOSEN} />;
}

/** Answer each `METHOD /path` with a status and a body, and record the calls. */
function show(replies: Record<string, [number, unknown]>) {
  const fetchMock = vi.fn((url: string, init: RequestInit = {}) => {
    const reply = replies[`${init.method ?? "GET"} ${url}`];
    if (!reply) throw new Error(`unexpected call: ${url}`);
    return Promise.resolve(Response.json(reply[1], { status: reply[0] }));
  });
  vi.stubGlobal("fetch", fetchMock);
  render(
    <MemoryRouter>
      <Routes>
        <Route index element={<Start />} />
        <Route path="runs/:runId/map" element={<Map />} />
      </Routes>
    </MemoryRouter>,
  );
  return fetchMock;
}

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

it("starts a run on the first downloaded document and opens its map", async () => {
  const fetchMock = show({
    "GET /api/documents": [200, { documents: DOCUMENTS }],
    "POST /api/runs": [202, { runId: "r1" }],
  });

  await screen.findByText("Scored on its 12 reviewed questions.");
  expect(screen.getByText("30 pages, 12 reviewed questions")).toBeTruthy();
  expect(screen.queryByRole("radio", { name: /MSCI/ })).toBeNull();
  expect(screen.getByText(/1 more document, not downloaded yet/)).toBeTruthy();
  fireEvent.click(screen.getByRole("button", { name: "Start the run" }));

  await screen.findByText("Map of r1");
  expect(fetchMock.mock.lastCall?.[1]?.body).toBe(
    JSON.stringify({ documentId: "ecb", components: CHOSEN }),
  );
});

it("uploads a PDF, then starts a run on it", async () => {
  const fetchMock = show({
    "GET /api/documents": [200, { documents: [] }],
    "POST /api/documents?name=my%20report.pdf": [201, { documentId: "my-report-1a2b" }],
    "POST /api/runs": [202, { runId: "r2" }],
  });
  const button = screen.getByRole<HTMLButtonElement>("button", { name: "Start the run" });
  expect(button.disabled).toBe(true);

  const file = new File(["%PDF-"], "my report.pdf", { type: "application/pdf" });
  fireEvent.change(screen.getByLabelText(/Your PDF/), { target: { files: [file] } });
  fireEvent.click(button);

  await screen.findByText("Map of r2");
  expect(fetchMock.mock.lastCall?.[1]?.body).toContain('"documentId":"my-report-1a2b"');
});

it("shows the backend's reason when a run cannot start, and lets you retry", async () => {
  show({
    "GET /api/documents": [200, { documents: DOCUMENTS }],
    "POST /api/runs": [409, { detail: "run `make corpus` first" }],
  });
  await screen.findByText(/Scored on its 12 reviewed/);

  fireEvent.click(screen.getByRole("button", { name: "Start the run" }));

  const problem = await screen.findByRole("alert");
  expect(problem.textContent).toContain("Run make corpus first.");
  expect(within(problem).getByRole("button", { name: "Copy make corpus" })).toBeTruthy();
  expect(screen.getByRole<HTMLButtonElement>("button", { name: "Start the run" }).disabled).toBe(
    false,
  );
});

function drop(file: File) {
  const dataTransfer = { types: ["Files"], items: [{ type: file.type }], files: [file] };
  fireEvent.dragEnter(document.body, { dataTransfer });
  const overlay = document.querySelector(".drop")?.className;
  fireEvent.drop(document.body, { dataTransfer });
  expect(document.querySelector(".drop")).toBeNull();
  return overlay;
}

it("takes a PDF dropped anywhere on the page, and refuses other files", async () => {
  Element.prototype.scrollIntoView = () => undefined;
  show({ "GET /api/documents": [200, { documents: DOCUMENTS }] });
  const ecb = await screen.findByRole<HTMLInputElement>("radio", { name: /ECB/ });

  expect(drop(new File(["x"], "notes.txt", { type: "text/plain" }))).toContain("drop-refused");
  expect(screen.getByRole("alert").textContent).toContain("notes.txt is not a PDF");
  expect(ecb.checked).toBe(true);

  drop(new File(["%PDF-"], "mine.pdf", { type: "application/pdf" }));
  expect(screen.queryByRole("alert")).toBeNull();
  expect(screen.getByRole<HTMLInputElement>("radio", { name: /mine.pdf/ }).checked).toBe(true);
});
