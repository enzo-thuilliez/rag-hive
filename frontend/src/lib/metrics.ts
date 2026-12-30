/** Names and meanings of the backend's metrics (`metric_names` in `evaluation/ranking.py`). */

const LABELS: Record<string, string> = {
  "recall tokens": "Recall per tokens",
  recall: "Recall",
  hit_rate: "Hit rate",
  ndcg: "nDCG",
  mrr: "MRR",
};

/** Family of a metric: `recall@2000 tokens` is `recall tokens`, `ndcg@5` is `ndcg`. */
export function metricFamily(metric: string): string {
  return metric.replace(/@\d+/, "");
}

/** Cut-off of a metric, empty when it has none. */
export function metricCutOff(metric: string): string {
  return /@(\d+)/.exec(metric)?.[1] ?? "";
}

/** Short name of a metric family. */
export function familyLabel(family: string): string {
  return LABELS[family] ?? family;
}

/** Short name of a metric with its cut-off: `Recall at 2000 tokens`, `nDCG@5`. */
export function metricLabel(metric: string): string {
  const family = metricFamily(metric);
  const cutOff = metricCutOff(metric);
  if (family === "recall tokens") return `Recall at ${cutOff} tokens`;
  return `${familyLabel(family)}${cutOff && `@${cutOff}`}`;
}

/** What a metric measures, for someone who has never met it. */
export function plainMetric(metric: string): string | undefined {
  const k = metricCutOff(metric);
  switch (metricFamily(metric)) {
    case "recall tokens":
      return `Of the passages to find, the share that is in the first ${k} tokens retrieved.`;
    case "recall":
      return `Of the passages to find, the share that is in the top ${k} chunks.`;
    case "hit_rate":
      return `The share of questions with at least one right passage in the top ${k} chunks.`;
    case "ndcg":
      return `Like recall in the top ${k}, but a passage counts more when it ranks higher.`;
    case "mrr":
      return "How high the first right passage ranks: 100% for first, 50% for second.";
    default:
      return undefined;
  }
}
