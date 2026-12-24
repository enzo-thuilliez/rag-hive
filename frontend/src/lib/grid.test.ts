import { describe, expect, it } from "vitest";
import {
  buildPipelines,
  fullSelection,
  selectionFromParams,
  selectionToSearch,
  toggleComponent,
} from "./grid";

describe("pipeline grid", () => {
  it("makes every combination with unique ids", () => {
    const pipelines = buildPipelines(fullSelection());
    expect(pipelines).toHaveLength(4 * 4 * 1 * 3);
    expect(new Set(pipelines.map(({ id }) => id)).size).toBe(48);
  });

  it("toggles a component but keeps the last one of a stage", () => {
    const without = toggleComponent(fullSelection(), "parser", "docling");
    expect(without.parser).toEqual(["pypdf", "pdfplumber", "pymupdf"]);
    expect(toggleComponent(without, "parser", "docling")).toEqual(fullSelection());
    expect(toggleComponent(without, "embedder", "bge-m3")).toBe(without);
  });

  it("survives a round trip through the URL", () => {
    const selection = { ...fullSelection(), parser: ["docling"], retriever: ["bm25", "hybrid"] };
    expect(selectionFromParams(new URLSearchParams(selectionToSearch(selection)))).toEqual(
      selection,
    );
    expect(selectionToSearch(fullSelection())).toBe("");
  });

  it("ignores unknown names in the URL", () => {
    expect(selectionFromParams(new URLSearchParams("parser=nope,pypdf&chunker=nope"))).toEqual({
      ...fullSelection(),
      parser: ["pypdf"],
    });
  });
});
