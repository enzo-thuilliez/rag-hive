// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter, Route, Routes, useParams } from "react-router";
import { afterEach, expect, it, vi } from "vitest";
import { StartRun } from "./StartRun";

const DOCUMENTS = [
  { id: "msci", title: "MSCI", pages: 191, ready: false, goldenQuestions: 0 },
  { id: "ecb", title: "ECB Bulletin", pages: 30, ready: true, goldenQuestions: 12 },
];

const CHOSEN = { parsers: ["pypdf"], chunkers: ["fixed"], retrievers: ["bm25"], rerankers: [] };

function Map() {
  return <p>Map of {useParams().runId}</p>;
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
        <Route index element={<StartRun components={CHOSEN} />} />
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

  await screen.findByText("30 pages. Scored on its 12 reviewed questions.");
  expect(screen.getByRole<HTMLOptionElement>("option", { name: /MSCI/ }).disabled).toBe(true);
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
  await screen.findByText(/12 reviewed/);

  fireEvent.click(screen.getByRole("button", { name: "Start the run" }));

  expect((await screen.findByRole("alert")).textContent).toBe("run `make corpus` first");
  expect(screen.getByRole<HTMLButtonElement>("button").disabled).toBe(false);
});
