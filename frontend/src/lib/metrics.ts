/** Names and meanings of the backend's metrics (`metric_names` in `evaluation/ranking.py`). */

const FAMILIES: Record<string, { label: string; hint: (cutOff: string) => string }> = {
  recall: { label: "Recall", hint: (k) => `share of the passages found in the top ${k} chunks` },
  hit_rate: {
    label: "Hit rate",
    hint: (k) => `share of questions with a passage in the top ${k} chunks`,
  },
  ndcg: { label: "nDCG", hint: (k) => `quality of the top ${k}, lower ranks discounted` },
  mrr: { label: "MRR", hint: () => "how high the first passage ranks" },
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
  if (family === "recall tokens") return "Recall per tokens";
  return FAMILIES[family]?.label ?? family;
}

/** What a metric measures, in one line. */
export function describeMetric(metric: string): string {
  const family = metricFamily(metric);
  const cutOff = metricCutOff(metric);
  if (family === "recall tokens")
    return `Recall at ${cutOff} tokens: share of the passages found in the first ${cutOff} tokens retrieved`;
  const known = FAMILIES[family];
  if (!known) return metric;
  return `${known.label}${cutOff && `@${cutOff}`}: ${known.hint(cutOff)}`;
}
