import { describe, expect, it } from "vitest";
import { DEMO_QUESTIONS, simulateOutcomes } from "../demo/demoRun";
import { fullSelection } from "./grid";
import { rankOutcomes } from "./ranking";
import { isClearlyBetter, questionScore } from "./scoring";

describe("questionScore", () => {
  it.each([
    [1, "recall", 1],
    [5, "recall", 1],
    [6, "recall", 0],
    [4, "mrr", 0.25],
    [11, "mrr", 0],
    [3, "ndcg", 0.5],
    [6, "ndcg", 0],
    [null, "mrr", 0],
  ] as const)("rank %s on %s scores %s", (rank, metric, expected) => {
    expect(questionScore(rank, metric)).toBeCloseTo(expected);
  });
});

describe("isClearlyBetter", () => {
  const scores = (hits: number) => Array.from({ length: 40 }, (_, i) => (i < hits ? 1 : 0));

  it("separates a large gap but not one question or no gap", () => {
    expect(isClearlyBetter(scores(35), scores(15))).toBe(true);
    expect(isClearlyBetter(scores(30), scores(29))).toBe(false);
    expect(isClearlyBetter(scores(30), scores(30))).toBe(false);
  });
});

describe("rankOutcomes", () => {
  const ranking = rankOutcomes(simulateOutcomes(fullSelection()), DEMO_QUESTIONS, "recall", "all");

  it("sorts best first and puts failed pipelines last without a score", () => {
    const scores = ranking.map(({ score }) => score ?? -1);
    expect(scores).toEqual([...scores].sort((a, b) => b - a));
    expect(ranking[0]?.standing).toBe("leader");
    expect(ranking.at(-1)).toMatchObject({ standing: "failed", score: null });
  });

  it("scores only the chosen kind of question", () => {
    const tables = rankOutcomes(
      simulateOutcomes(fullSelection()),
      DEMO_QUESTIONS,
      "recall",
      "table",
    );
    // 10 table questions: every score is a multiple of 0.1.
    for (const { score } of tables) if (score !== null) expect((score * 10) % 1).toBeCloseTo(0);
  });
});
