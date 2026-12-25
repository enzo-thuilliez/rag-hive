// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import type { RunResults } from "../api/results";
import { ResultsPage } from "./ResultsPage";

const COSTS = { indexSeconds: 1.25, queryMs: 3 };

const REPORT: RunResults = {
  documentId: "ecb",
  questionSource: "golden",
  summary: "Use the recursive chunker.",
  metric: "recall@2000 tokens",
  metrics: ["recall@2000 tokens", "recall@5", "recall@10", "mrr"],
  questionTypes: ["factual", "multi_hop"],
  questions: [
    { id: "q1", text: "What is the fee?", type: "factual" },
    { id: "q2", text: "Who pays it?", type: "multi_hop" },
  ],
  ranking: [
    {
      ...COSTS,
      pipeline: {
        id: "1",
        parser: "pypdf",
        chunker: "recursive",
        embedder: null,
        retriever: "bm25",
        reranker: null,
      },
      score: 1,
      values: [1, 1],
      tiedWithBest: false,
      error: null,
    },
    {
      ...COSTS,
      pipeline: {
        id: "2",
        parser: "pypdf",
        chunker: "fixed",
        embedder: null,
        retriever: "bm25",
        reranker: null,
      },
      score: 0.5,
      values: [1, 0],
      tiedWithBest: true,
      error: null,
    },
    {
      ...COSTS,
      pipeline: {
        id: "3",
        parser: "pypdf",
        chunker: "fixed",
        embedder: "bge",
        retriever: "dense",
        reranker: null,
      },
      score: null,
      values: [],
      tiedWithBest: false,
      error: "no model",
    },
  ],
};

function show(status: number, body: unknown) {
  const urls: string[] = [];
  vi.stubGlobal("fetch", (url: string) => {
    urls.push(url);
    return Promise.resolve(Response.json(body, { status }));
  });
  render(
    <MemoryRouter initialEntries={["/runs/r1/results"]}>
      <Routes>
        <Route path="runs/:runId/results" element={<ResultsPage />} />
      </Routes>
    </MemoryRouter>,
  );
  return urls;
}

beforeEach(() => {
  vi.stubGlobal(
    "ResizeObserver",
    class {
      observe() {
        return undefined;
      }
      disconnect() {
        return undefined;
      }
    },
  );
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

it("shows the ranking, its ties and why a pipeline failed", async () => {
  show(200, REPORT);

  expect((await screen.findByRole("heading", { level: 1 })).textContent).toBe("Too close to call");
  expect(screen.getByText("ecb, 2 questions reviewed by a person")).toBeTruthy();
  expect(screen.getByText("Use the recursive chunker.")).toBeTruthy();
  const rows = screen.getAllByRole("listitem").filter((row) => row.className.startsWith("row "));
  expect(rows.map((row) => row.className)).toEqual([
    "row row-leader",
    "row row-tied",
    "row row-failed",
  ]);
  const [best, , failed] = rows;
  expect(best && within(best).getByText("100%")).toBeTruthy();
  expect(failed && within(failed).getByText("no model")).toBeTruthy();
});

it("asks the backend for another metric, cut-off or kind of question", async () => {
  const urls = show(200, { ...REPORT, metric: "recall@5" });

  fireEvent.click(await screen.findByRole("button", { name: "10" }));
  fireEvent.click(await screen.findByRole("button", { name: "multi hop" }));
  fireEvent.click(await screen.findByRole("button", { name: "MRR" }));

  await vi.waitFor(() => {
    expect(urls).toEqual([
      "/api/runs/r1/results",
      "/api/runs/r1/results?metric=recall%4010",
      "/api/runs/r1/results?metric=recall%4010&questionType=multi_hop",
      "/api/runs/r1/results?metric=mrr&questionType=multi_hop",
    ]);
  });
});

it("says why a run has no results", async () => {
  show(409, { detail: "the run is not finished" });
  expect((await screen.findByRole("alert")).textContent).toBe("the run is not finished");
});
