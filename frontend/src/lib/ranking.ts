/** Ranks simulated outcomes and groups the pipelines the questions can't tell apart. */
import type { DemoOutcome, DemoQuestion, QuestionKind } from "../demo/demoRun";
import { STAGES, type Stage } from "./grid";
import { isClearlyBetter, mean, questionScore, type Metric } from "./scoring";

/** One pipeline in the ranking. */
export interface RankedOutcome {
  outcome: DemoOutcome;
  /** Mean score over the questions in play; null when the pipeline failed. */
  score: number | null;
  /** `leader` has the best score, `tied` can't be told apart from it. */
  standing: "leader" | "tied" | "behind" | "failed";
}

/** Rank outcomes on `metric`, best first and failures last, over one kind of question or all. */
export function rankOutcomes(
  outcomes: readonly DemoOutcome[],
  questions: readonly DemoQuestion[],
  metric: Metric,
  kind: QuestionKind | "all",
): RankedOutcome[] {
  const scored = outcomes.map((outcome) => {
    const perQuestion = outcome.ranks
      .filter((_, index) => kind === "all" || questions[index]?.kind === kind)
      .map((rank) => questionScore(rank, metric));
    return { outcome, perQuestion, score: outcome.error === null ? mean(perQuestion) : null };
  });
  scored.sort((a, b) => (b.score ?? -1) - (a.score ?? -1));
  const best = scored[0];
  return scored.map((entry) => {
    const { outcome, score, perQuestion } = entry;
    if (score === null) return { outcome, score, standing: "failed" };
    if (entry === best) return { outcome, score, standing: "leader" };
    const behind = best !== undefined && isClearlyBetter(best.perQuestion, perQuestion);
    return { outcome, score, standing: behind ? "behind" : "tied" };
  });
}

/** Mean score of every pipeline using a component. */
export interface ComponentMean {
  name: string;
  score: number;
}

/** For each stage, its components with the mean score of the pipelines using them, best first. */
export function componentMeans(ranking: readonly RankedOutcome[]): Record<Stage, ComponentMean[]> {
  const forStage = (stage: Stage): ComponentMean[] => {
    const scores = new Map<string, number[]>();
    for (const { outcome, score } of ranking) {
      if (score === null) continue;
      const name = outcome.pipeline[stage];
      scores.set(name, [...(scores.get(name) ?? []), score]);
    }
    return [...scores]
      .map(([name, values]) => ({ name, score: mean(values) }))
      .sort((a, b) => b.score - a.score);
  };
  const [parser, chunker, embedder, retriever] = STAGES.map(forStage);
  return {
    parser: parser ?? [],
    chunker: chunker ?? [],
    embedder: embedder ?? [],
    retriever: retriever ?? [],
  };
}
