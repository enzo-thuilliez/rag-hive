// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router";
import { afterEach, expect, it, vi } from "vitest";
import type { QuestionDetail, QuestionHit } from "../api/questions";
import { QuestionPage } from "./QuestionPage";

const HIT: QuestionHit = {
  text: "Contact us",
  page: 9,
  pageEnd: 9,
  elementType: "text",
  bbox: null,
  passages: [],
};
const BOX = { x0: 10, y0: 20, x1: 200, y1: 40 };

const DETAIL: QuestionDetail = {
  id: "fee",
  documentId: "ecb",
  text: "What is the fee?",
  answer: "0.35%",
  type: "factual",
  passages: [{ page: 7, text: "The fee is 0.35%", boxes: [BOX] }],
  pipelines: [
    { pipelineId: "cfg-1", error: null, hits: [HIT] },
    { pipelineId: "cfg-2", error: "no model", hits: [] },
    {
      pipelineId: "cfg-3",
      error: null,
      hits: [HIT, { ...HIT, text: "The fee is 0.35%", page: 7, bbox: BOX, passages: [0] }],
    },
  ],
};

const RESULTS = {
  metric: "mrr",
  summary: "",
  metrics: [],
  questionTypes: [],
  questions: ["cost", "fee", "term"].map((id) => ({ id, text: id, type: "factual" })),
  ranking: ["fixed", "recursive", "parent-child"].map((chunker, index) => ({
    pipeline: {
      id: `cfg-${String(index + 1)}`,
      parser: "pypdf",
      chunker,
      embedder: null,
      retriever: "bm25",
    },
  })),
};

function show(reply: (url: string) => Response) {
  vi.stubGlobal("fetch", (url: string) => Promise.resolve(reply(url)));
  render(
    <MemoryRouter initialEntries={["/runs/r1/questions/fee"]}>
      <Routes>
        <Route path="runs/:runId/questions/:questionId" element={<QuestionPage />} />
      </Routes>
    </MemoryRouter>,
  );
}

/** Tell the page image it has loaded: jsdom loads none. */
function loadImage() {
  const image = screen.getByRole<HTMLImageElement>("img");
  Object.defineProperties(image, { naturalWidth: { value: 600 }, naturalHeight: { value: 800 } });
  fireEvent.load(image);
  return image;
}

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

it("shows the passage on its page and who found it, best first", async () => {
  show((url) => Response.json(url.endsWith("/results") ? RESULTS : DETAIL));

  await screen.findByText("Found by 1 of 2 pipelines");
  const [best, missed, failed] = screen.getAllByRole("button", { name: /pypdf/ });
  expect(best?.textContent).toBe("pypdf → parent-child → bm25Found at rank 2");
  expect(missed?.textContent).toContain("Missed it");
  expect(failed?.textContent).toContain("Failed");
  const image = loadImage();
  expect(image.getAttribute("src")).toBe("/api/documents/ecb/pages/7");
  const overlay = document.querySelector("svg");
  expect(overlay?.getAttribute("viewBox")).toBe("0 0 300 400");
  expect(overlay?.querySelector(".pdf-passage")?.getAttribute("width")).toBe("190");
});

it("outlines the chunk picked, or says why it can't", async () => {
  show((url) => Response.json(url.endsWith("/results") ? RESULTS : DETAIL));

  fireEvent.click(await screen.findByRole("button", { name: /has the passage/ }));
  loadImage();
  expect(document.querySelector(".pdf-chunk")).not.toBeNull();

  fireEvent.click(screen.getByRole("button", { name: /Contact us/ }));
  expect(loadImage().getAttribute("src")).toBe("/api/documents/ecb/pages/9");
  expect(document.querySelector(".pdf-chunk")).toBeNull();
  const page = within(screen.getByRole("region", { name: "Document" }));
  expect(page.getByText(/gives no position/)).toBeTruthy();
});

it("explains why a pipeline missed the question", async () => {
  show((url) => Response.json(url.endsWith("/results") ? RESULTS : DETAIL));

  fireEvent.click(await screen.findByRole("button", { name: /Missed it/ }));
  expect(screen.getByRole("status").textContent).toBe(
    "Missed: its only chunk doesn't hold an expected passage. The closest is page 9, 2 pages away.",
  );
});

it("moves to the next and previous question", async () => {
  const urls: string[] = [];
  show((url) => {
    urls.push(url);
    return Response.json(url.endsWith("/results") ? RESULTS : DETAIL);
  });

  await screen.findByText("Question 2 of 3");
  fireEvent.keyDown(document.body, { key: "ArrowRight" });
  await screen.findByText("Question 3 of 3");
  expect(urls).toContain("/api/runs/r1/questions/term");
  expect(screen.queryByRole("link", { name: "Next" })).toBeNull();
  expect(screen.getByRole("link", { name: "Previous" }).getAttribute("href")).toBe(
    "/runs/r1/questions/fee",
  );
});

it("says why a question can't be shown", async () => {
  show(() => Response.json({ detail: "the run has no question 'fee'" }, { status: 404 }));
  expect((await screen.findByRole("alert")).textContent).toContain("no question 'fee'");
});
