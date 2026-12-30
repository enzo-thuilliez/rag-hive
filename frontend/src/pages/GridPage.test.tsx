// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router";
import { afterEach, expect, it, vi } from "vitest";
import type { ComponentItem, ComponentsResponse, RetrieverItem } from "../api/components";
import type { RunItem } from "../api/runs";
import { GridPage } from "./GridPage";

function item(name: string, missing: string | null = null): ComponentItem {
  return { name, summary: "", missing };
}

function retriever(name: string, onlyWith: string | null = null): RetrieverItem {
  return { ...item(name), usesEmbeddings: false, onlyWith };
}

const COMPONENTS: ComponentsResponse = {
  parsers: [item("pypdf"), item("docling", "run `uv sync --extra docling`")],
  chunkers: [item("fixed"), item("page")],
  embedders: [item("bge", "run `uv sync --extra embeddings`")],
  retrievers: [retriever("bm25"), retriever("colpali", "page")],
  rerankers: [item("cross-encoder")],
};
const DOCUMENTS = [
  { id: "ecb", title: "ECB", pages: 30, ready: true, goldenQuestions: 12 },
  { id: "msci", title: "MSCI", pages: 191, ready: true, goldenQuestions: 0 },
];

let sent: unknown = null;

function show(components: ComponentsResponse | null, runs: RunItem[] = [], address = "/") {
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
  vi.stubGlobal("fetch", (url: string, init: RequestInit = {}) => {
    if (!components) return Promise.reject(new TypeError("fetch failed"));
    if (init.method === "POST") {
      sent = JSON.parse(init.body as string);
      return Promise.resolve(Response.json({ runId: "r1" }));
    }
    if (url.endsWith("/components")) return Promise.resolve(Response.json(components));
    if (url.endsWith("/documents")) return Promise.resolve(Response.json({ documents: DOCUMENTS }));
    return Promise.resolve(Response.json({ runs }));
  });
  render(
    <MemoryRouter initialEntries={[address]}>
      <Routes>
        <Route index element={<GridPage />} />
        <Route path="runs/:runId/map" element={<p>The map</p>} />
      </Routes>
    </MemoryRouter>,
  );
}

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  sent = null;
});

it("starts a run on the components switched on", async () => {
  show(COMPONENTS);
  // colpali only runs on whole pages: bm25 on both chunkers, colpali on one.
  await screen.findByText(/holds 3 pipelines/);
  await screen.findByText(/Scored on its 12 reviewed/);

  fireEvent.click(screen.getByRole("button", { name: "fixed" }));
  expect(screen.getByText(/holds 2 pipelines/)).toBeTruthy();
  fireEvent.click(screen.getByRole("button", { name: "Start the run" }));

  await screen.findByText("The map");
  expect(sent).toEqual({
    documentId: "ecb",
    components: {
      parsers: ["pypdf"],
      chunkers: ["page"],
      retrievers: ["bm25", "colpali"],
      rerankers: [],
    },
  });
});

it("leaves the choice to the Planner when everything is on", async () => {
  show(COMPONENTS);
  await screen.findByText(/holds 3 pipelines/);
  await screen.findByText(/Scored on its 12 reviewed/);

  fireEvent.click(screen.getByRole("button", { name: "Start the run" }));

  await screen.findByText("The map");
  expect(sent).toEqual({ documentId: "ecb", components: null });
});

it("runs every pipeline with and without a reranker once it is switched on", async () => {
  show(COMPONENTS);
  await screen.findByText(/holds 3 pipelines/);
  await screen.findByText(/Scored on its 12 reviewed/);

  const reranker = screen.getByRole("button", { name: "cross-encoder" });
  expect(reranker.getAttribute("aria-pressed")).toBe("false");
  fireEvent.click(reranker);
  expect(screen.getByText(/holds 6 pipelines/)).toBeTruthy();
  fireEvent.click(screen.getByRole("button", { name: "Start the run" }));

  await screen.findByText("The map");
  expect(sent).toMatchObject({ components: { rerankers: ["cross-encoder"] } });
});

it("says how to get a component that can't run, where it is asked for", async () => {
  show(COMPONENTS);
  const docling = await screen.findByRole("button", { name: /docling/ });
  expect(screen.queryByText("uv sync --extra docling")).toBeNull();

  fireEvent.click(docling);

  expect(screen.getByText("uv sync --extra docling")).toBeTruthy();
  expect(screen.getByRole("button", { name: "Copy uv sync --extra docling" })).toBeTruthy();
  expect(docling.getAttribute("aria-expanded")).toBe("true");
  expect(screen.getByText(/holds 3 pipelines/)).toBeTruthy();
  fireEvent.click(docling);
  expect(screen.queryByText("uv sync --extra docling")).toBeNull();
});

it("says why the last frame of a box can't be switched off", async () => {
  show(COMPONENTS);

  fireEvent.click(await screen.findByRole("button", { name: "pypdf" }));

  expect(screen.getByText("pypdf has to stay.")).toBeTruthy();
  expect(screen.getByRole("button", { name: "pypdf" }).getAttribute("aria-pressed")).toBe("true");
});

it("links to the run going on instead of starting another", async () => {
  const startedAt = new Date(Date.now() - 180_000).toISOString();
  show(COMPONENTS, [{ runId: "r9", documentId: "ecb", startedAt, status: "running" }]);

  const link = await screen.findByRole("link", { name: "Watch it live" });

  expect(link.getAttribute("href")).toBe("/runs/r9/map");
  expect(screen.getByText(/started 3 minutes ago/)).toBeTruthy();
  expect(screen.queryByRole("button", { name: "Start the run" })).toBeNull();
});

it("takes the document named in the address, until another is picked", async () => {
  show(COMPONENTS, [], "/?document=msci");
  const msci = await screen.findByRole<HTMLInputElement>("radio", { name: /MSCI/ });
  expect(msci.checked).toBe(true);

  // Switching a frame keeps it.
  fireEvent.click(await screen.findByRole("button", { name: "fixed" }));
  expect(msci.checked).toBe(true);

  const ecb = screen.getByRole<HTMLInputElement>("radio", { name: /ECB/ });
  fireEvent.click(ecb);
  await waitFor(() => {
    expect(ecb.checked).toBe(true);
  });
});

it("offers the simulation without a backend", async () => {
  show(null);
  await screen.findByText("This is a simulation");

  fireEvent.click(screen.getByRole("button", { name: "docling" }));

  expect(screen.getByRole("link", { name: "Simulate 36 pipelines" }).getAttribute("href")).toBe(
    "/runs/demo/map?parser=pypdf,pdfplumber,pymupdf",
  );
});
