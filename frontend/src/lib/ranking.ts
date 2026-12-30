/** Rows of the results page, from the backend's ranking or from simulated outcomes. */
import type { PipelineResult, ResultPipeline } from "../api/results";
import type { DemoOutcome, DemoQuestion, QuestionKind } from "../demo/demoRun";
import { NO_EMBEDDER, NO_RERANKER, PARTS, type Part, type Pipeline } from "./grid";
import { isClearlyBetter, mean, questionScore, type Metric } from "./scoring";

/** One pipeline in the ranking, simulated or real. */
export interface RankedOutcome {
  pipeline: Pipeline;
  /** Mean score over the questions in play; null when the pipeline failed. */
  score: number | null;
  /** `leader` has the best score, `tied` can't be told apart from it. */
  standing: "leader" | "tied" | "behind" | "failed";
  /** Score of each question, between 0 and 1. Empty when the pipeline failed. */
  values: readonly number[];
  /** Seconds from the PDF to a searchable index. */
  indexSeconds: number;
  /** Milliseconds to retrieve for one question. */
  queryMs: number;
  error: string | null;
}

/** Name the parts a backend pipeline does without. */
export function toPipeline(pipeline: ResultPipeline): Pipeline {
  return {
    ...pipeline,
    embedder: pipeline.embedder ?? NO_EMBEDDER,
    reranker: pipeline.reranker ?? NO_RERANKER,
  };
}

/** Turn the backend's ranking, already sorted and with its ties, into rows. */
export function rankResults(ranking: readonly PipelineResult[]): RankedOutcome[] {
  return ranking.map((result, index) => ({
    pipeline: toPipeline(result.pipeline),
    score: result.score,
    standing:
      result.score === null
        ? "failed"
        : index === 0
          ? "leader"
          : result.tiedWithBest
            ? "tied"
            : "behind",
    values: result.values,
    indexSeconds: result.indexSeconds,
    queryMs: result.queryMs,
    error: result.score === null ? (result.error ?? "No question to score it on") : null,
  }));
}

/** Rank outcomes on `metric`, best first and failures last, over one kind of question or all. */
export function rankOutcomes(
  outcomes: readonly DemoOutcome[],
  questions: readonly DemoQuestion[],
  metric: Metric,
  kind: QuestionKind | "all",
): RankedOutcome[] {
  const scored = outcomes.map((outcome) => {
    const values = outcome.ranks.map((rank) => questionScore(rank, metric));
    const perQuestion = values.filter(
      (_, index) => kind === "all" || questions[index]?.kind === kind,
    );
    return {
      outcome,
      values,
      perQuestion,
      score: outcome.error === null ? mean(perQuestion) : null,
    };
  });
  scored.sort((a, b) => (b.score ?? -1) - (a.score ?? -1));
  const best = scored[0];
  return scored.map((entry) => {
    const { score, perQuestion, values } = entry;
    const { pipeline, indexSeconds, queryMs, error } = entry.outcome;
    const row = { pipeline, score, values, indexSeconds, queryMs, error };
    if (score === null) return { ...row, standing: "failed" };
    if (entry === best) return { ...row, standing: "leader" };
    const behind = best !== undefined && isClearlyBetter(best.perQuestion, perQuestion);
    return { ...row, standing: behind ? "behind" : "tied" };
  });
}

/** Mean score of every pipeline using a component. */
export interface ComponentMean {
  name: string;
  score: number;
}

/** For each part, its components with the mean score of the pipelines using them, best first. */
export function componentMeans(ranking: readonly RankedOutcome[]): Record<Part, ComponentMean[]> {
  const forPart = (part: Part): ComponentMean[] => {
    const scores = new Map<string, number[]>();
    for (const { pipeline, score } of ranking) {
      if (score === null) continue;
      const name = pipeline[part];
      scores.set(name, [...(scores.get(name) ?? []), score]);
    }
    return [...scores]
      .map(([name, values]) => ({ name, score: mean(values) }))
      .sort((a, b) => b.score - a.score);
  };
  const [parser, chunker, embedder, retriever, reranker] = PARTS.map(forPart);
  return {
    parser: parser ?? [],
    chunker: chunker ?? [],
    embedder: embedder ?? [],
    retriever: retriever ?? [],
    reranker: reranker ?? [],
  };
}

/** How much the choice of a component matters: its best and worst options, on average. */
export interface PartGap {
  part: Part;
  best: ComponentMean;
  worst: ComponentMean;
}

/** The parts where pipelines differ, those with the widest gap first. */
export function partGaps(means: Record<Part, readonly ComponentMean[]>): PartGap[] {
  return PARTS.flatMap((part) => {
    const best = means[part][0];
    const worst = means[part].at(-1);
    return best && worst && best !== worst ? [{ part, best, worst }] : [];
  }).sort((a, b) => b.best.score - b.worst.score - (a.best.score - a.worst.score));
}

/** The pipeline that spends the least of one kind of time, among those that ran. */
export function quickest(
  ranking: readonly RankedOutcome[],
  cost: "indexSeconds" | "queryMs",
): RankedOutcome | undefined {
  return ranking
    .filter(({ error }) => error === null)
    .reduce<RankedOutcome | undefined>(
      (best, row) => (best === undefined || row[cost] < best[cost] ? row : best),
      undefined,
    );
}

/** Percentage without decimals, the way scores are shown everywhere. */
export function percent(score: number): string {
  return `${String(Math.round(score * 100))}%`;
}

/** One decimal under 10, none above: 0.4, 7.2, 58. */
export function amount(value: number): string {
  return value.toLocaleString("en", { maximumFractionDigits: value < 10 ? 1 : 0 });
}
