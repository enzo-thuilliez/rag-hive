/** The pipeline grid: which components are in play and every combination they make. */

/** The four decisions a RAG pipeline makes, in order. */
export const STAGES = ["parser", "chunker", "embedder", "retriever"] as const;

/** One of the four decisions. */
export type Stage = (typeof STAGES)[number];

/**
 * Components the simulated run can combine. In a real run, the Planner picks among those
 * registered in the backend.
 */
export const PLANNED_COMPONENTS: Record<Stage, readonly string[]> = {
  parser: ["pypdf", "pdfplumber", "pymupdf", "docling"],
  chunker: ["fixed", "recursive", "markdown", "parent-child"],
  embedder: ["bge-m3"],
  retriever: ["bm25", "dense", "hybrid"],
};

/** Components switched on for each stage. */
export type GridSelection = Record<Stage, string[]>;

/** One pipeline: a component name per stage. */
export interface Pipeline extends Record<Stage, string> {
  id: string;
}

/** Every planned component switched on. */
export function fullSelection(): GridSelection {
  return {
    parser: [...PLANNED_COMPONENTS.parser],
    chunker: [...PLANNED_COMPONENTS.chunker],
    embedder: [...PLANNED_COMPONENTS.embedder],
    retriever: [...PLANNED_COMPONENTS.retriever],
  };
}

/** Switch a component on or off. The last one of a stage stays on: a pipeline needs all four. */
export function toggleComponent(
  selection: GridSelection,
  stage: Stage,
  name: string,
): GridSelection {
  const current = selection[stage];
  if (current.includes(name) && current.length === 1) return selection;
  const next = PLANNED_COMPONENTS[stage].filter((candidate) =>
    candidate === name ? !current.includes(name) : current.includes(candidate),
  );
  return { ...selection, [stage]: next };
}

/** Every combination of the selected components, in stage order. Ids are `cfg-1`, `cfg-2`... */
export function buildPipelines(selection: GridSelection): Pipeline[] {
  const pipelines: Pipeline[] = [];
  for (const parser of selection.parser)
    for (const chunker of selection.chunker)
      for (const embedder of selection.embedder)
        for (const retriever of selection.retriever)
          pipelines.push({
            id: `cfg-${String(pipelines.length + 1)}`,
            parser,
            chunker,
            embedder,
            retriever,
          });
  return pipelines;
}

/** Read a selection from URL parameters. Unknown names are dropped; an empty stage means all. */
export function selectionFromParams(params: URLSearchParams): GridSelection {
  const selection = fullSelection();
  for (const stage of STAGES) {
    const wanted = (params.get(stage) ?? "").split(",");
    const known = PLANNED_COMPONENTS[stage].filter((name) => wanted.includes(name));
    if (known.length > 0) selection[stage] = known;
  }
  return selection;
}

/** Write a selection as URL parameters, leaving out stages where everything is on. */
export function selectionToSearch(selection: GridSelection): string {
  const parts = STAGES.filter(
    (stage) => selection[stage].length < PLANNED_COMPONENTS[stage].length,
  ).map((stage) => `${stage}=${selection[stage].join(",")}`);
  return parts.length > 0 ? `?${parts.join("&")}` : "";
}

/** Stands for the embedder of a pipeline that has none, such as BM25 alone. */
export const NO_EMBEDDER = "none";

/** The pipeline as one readable line. */
export function pipelineLabel(pipeline: Record<Stage, string>): string {
  return STAGES.map((stage) => pipeline[stage])
    .filter((name) => name !== NO_EMBEDDER)
    .join(" → ");
}
