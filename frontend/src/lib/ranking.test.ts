import { expect, it } from "vitest";
import { componentMeans, partGaps, quickest, rankResults } from "./ranking";

const row = (chunker: string, retriever: string, score: number | null, queryMs: number) => ({
  pipeline: {
    id: `${chunker}-${retriever}`,
    parser: "pypdf",
    chunker,
    embedder: null,
    retriever,
    reranker: null,
  },
  score,
  values: [],
  tiedWithBest: false,
  error: score === null ? "no model" : null,
  indexSeconds: 1,
  queryMs,
});

const RANKING = rankResults([
  row("recursive", "hybrid", 0.9, 40),
  row("recursive", "bm25", 0.8, 3),
  row("fixed", "hybrid", 0.5, 30),
  row("fixed", "bm25", 0.4, 2),
  row("fixed", "dense", null, 0),
]);

it("puts the choice that matters most first, and leaves out those with one option", () => {
  const gaps = partGaps(componentMeans(RANKING));
  expect(gaps.map(({ part, best, worst }) => [part, best.name, worst.name])).toEqual([
    ["chunker", "recursive", "fixed"],
    ["retriever", "hybrid", "bm25"],
  ]);
});

it("never calls a failed pipeline the quickest", () => {
  expect(quickest(RANKING, "queryMs")?.pipeline.id).toBe("fixed-bm25");
  expect(quickest(RANKING.slice(4), "queryMs")).toBeUndefined();
});
