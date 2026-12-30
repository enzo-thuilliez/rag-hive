/**
 * Retrieval scores from per-question ranks, and which pipelines the data can tell apart.
 *
 * Every question here has exactly one relevant passage, so recall@k and hit rate@k coincide.
 */
import { seededRandom } from "./random";

/** Metrics the results page can rank on. */
export const METRICS = {
  recall: {
    label: "Recall@5",
    hint: "The share of questions whose passage is in the top 5 chunks.",
  },
  mrr: {
    label: "MRR@10",
    hint: "How high the passage ranks: 100% for first, 50% for second, nothing after the tenth.",
  },
  ndcg: {
    label: "nDCG@5",
    hint: "Like recall in the top 5, but a passage counts more when it ranks higher.",
  },
} as const;

/** One ranking metric. */
export type Metric = keyof typeof METRICS;

/** Every metric, in display order. */
export const METRIC_KEYS = Object.keys(METRICS) as readonly Metric[];

/** Score of one question given the 1-based rank of its passage, or null when it was missed. */
export function questionScore(rank: number | null, metric: Metric): number {
  if (rank === null) return 0;
  switch (metric) {
    case "recall":
      return rank <= 5 ? 1 : 0;
    case "mrr":
      return rank <= 10 ? 1 / rank : 0;
    case "ndcg":
      return rank <= 5 ? 1 / Math.log2(rank + 1) : 0;
  }
}

/** Arithmetic mean; 0 for an empty list. */
export function mean(values: readonly number[]): number {
  return values.length === 0 ? 0 : values.reduce((sum, value) => sum + value, 0) / values.length;
}

const RESAMPLES = 1000;

/**
 * Whether `best` beats `other` beyond resampling noise.
 *
 * Paired bootstrap over questions: both lists score the same questions in the same order. They
 * are told apart when the 2.5th percentile of the mean difference is above zero. There is no
 * correction for comparing many pipelines at once.
 */
export function isClearlyBetter(best: readonly number[], other: readonly number[]): boolean {
  const differences = best.map((score, index) => score - (other[index] ?? 0));
  const count = differences.length;
  if (count === 0) return false;
  const random = seededRandom(20_261);
  const means: number[] = [];
  for (let sample = 0; sample < RESAMPLES; sample += 1) {
    let sum = 0;
    for (let draw = 0; draw < count; draw += 1) {
      sum += differences[Math.floor(random() * count)] ?? 0;
    }
    means.push(sum / count);
  }
  means.sort((a, b) => a - b);
  return (means[Math.floor(RESAMPLES * 0.025)] ?? 0) > 0;
}
