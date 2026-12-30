/** What a pipeline made of one question, in ranks and in words. */
import type { PipelineHits, QuestionDetail, QuestionHit } from "../api/questions";

/** How a pipeline did on a question. */
export type Finding = "found" | "missed" | "failed";

/** Rank of the first chunk that completes an expected passage, or null when none does. */
export function firstFound({ hits }: PipelineHits): number | null {
  const index = hits.findIndex(({ passages }) => passages.length > 0);
  return index < 0 ? null : index + 1;
}

/** Whether a pipeline found an expected passage, missed them all or didn't run. */
export function findingOf(pipeline: PipelineHits): Finding {
  if (pipeline.error !== null) return "failed";
  return firstFound(pipeline) === null ? "missed" : "found";
}

/** `page 7`, or `pages 7 to 8` for a chunk that runs over. */
export function pagesOf({ page, pageEnd }: Pick<QuestionHit, "page" | "pageEnd">): string {
  return page === pageEnd ? `page ${String(page)}` : `pages ${String(page)} to ${String(pageEnd)}`;
}

/** The chunk closest to an expected passage, and how many pages away it is. */
export function nearestHit(
  hits: readonly QuestionHit[],
  passages: QuestionDetail["passages"],
): { hit: QuestionHit; pages: number } | null {
  let nearest: { hit: QuestionHit; pages: number } | null = null;
  for (const hit of hits)
    for (const passage of passages) {
      const pages = Math.max(hit.page - passage.page, passage.page - hit.pageEnd, 0);
      if (!nearest || pages < nearest.pages) nearest = { hit, pages };
    }
  return nearest;
}

/** Say in a sentence or two how a pipeline did, and why that counts as found or missed. */
export function explainFinding(
  pipeline: PipelineHits,
  passages: QuestionDetail["passages"],
): string {
  const count = pipeline.hits.length;
  if (count === 0) return "It retrieved nothing for this question.";
  const rank = firstFound(pipeline);
  if (rank !== null) {
    const before =
      rank === 1
        ? "nothing came before it"
        : `${String(rank - 1)} other ${rank === 2 ? "chunk" : "chunks"} came first`;
    const found = new Set(pipeline.hits.flatMap((hit) => hit.passages)).size;
    const all =
      passages.length > 1
        ? ` In all it found ${String(found)} of the ${String(passages.length)} passages.`
        : "";
    return `Found: chunk ${String(rank)} of ${String(count)} completes an expected passage, and ${before}.${all}`;
  }
  const nearest = nearestHit(pipeline.hits, passages);
  const close = !nearest
    ? ""
    : nearest.pages === 0
      ? ` It did reach the right page (${pagesOf(nearest.hit)}), with other text.`
      : ` The closest is ${pagesOf(nearest.hit)}, ${String(nearest.pages)} ${nearest.pages === 1 ? "page" : "pages"} away.`;
  return `Missed: ${count === 1 ? "its only chunk doesn't hold" : `none of its ${String(count)} chunks holds`} an expected passage.${close}`;
}
