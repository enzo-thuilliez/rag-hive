/** The pipeline grid: which components are in play and every combination they make. */

/** The four decisions a RAG pipeline makes, in order. */
export const STAGES = ["parser", "chunker", "embedder", "retriever"] as const;

/** One of the four decisions. */
export type Stage = (typeof STAGES)[number];

/** What can tell two pipelines apart: the four decisions, and the optional reranker. */
export const PARTS = [...STAGES, "reranker"] as const;

/** One of `PARTS`. */
export type Part = (typeof PARTS)[number];

/** Stands for the embedder of a pipeline that has none, such as BM25 alone. */
export const NO_EMBEDDER = "none";

/** Stands for the reranker of a pipeline that has none. */
export const NO_RERANKER = "no reranker";

/**
 * Components the simulated run can combine. A real run uses those registered in the backend
 * (`realGrid.ts`).
 */
export const PLANNED_COMPONENTS: Catalog = {
  parser: ["pypdf", "pdfplumber", "pymupdf", "docling"],
  chunker: ["fixed", "recursive", "markdown", "parent-child"],
  embedder: ["bge-m3"],
  retriever: ["bm25", "dense", "hybrid"],
};

/** The components to choose from, by stage. */
export type Catalog = Record<Stage, readonly string[]>;

/** Components switched on for each stage. */
export type GridSelection = Record<Stage, string[]>;

/** One pipeline: a name per part, `NO_EMBEDDER` or `NO_RERANKER` when it has none. */
export interface Pipeline extends Record<Part, string> {
  id: string;
}

/** Every component switched on. */
export function fullSelection(catalog: Catalog = PLANNED_COMPONENTS): GridSelection {
  return {
    parser: [...catalog.parser],
    chunker: [...catalog.chunker],
    embedder: [...catalog.embedder],
    retriever: [...catalog.retriever],
  };
}

/** Switch a component on or off. The last one of a stage stays on: a pipeline needs all four. */
export function toggleComponent(
  selection: GridSelection,
  stage: Stage,
  name: string,
  catalog: Catalog = PLANNED_COMPONENTS,
): GridSelection {
  const current = selection[stage];
  if (current.includes(name) && current.length === 1) return selection;
  const next = catalog[stage].filter((candidate) =>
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
            reranker: NO_RERANKER,
          });
  return pipelines;
}

/** Read a selection from URL parameters. Unknown names are dropped; an empty stage means all. */
export function selectionFromParams(
  params: URLSearchParams,
  catalog: Catalog = PLANNED_COMPONENTS,
): GridSelection {
  const selection = fullSelection(catalog);
  for (const stage of STAGES) {
    const wanted = (params.get(stage) ?? "").split(",");
    const known = catalog[stage].filter((name) => wanted.includes(name));
    if (known.length > 0) selection[stage] = known;
  }
  return selection;
}

/** Write a selection as URL parameters, leaving out stages where everything is on. */
export function selectionToSearch(
  selection: GridSelection,
  catalog: Catalog = PLANNED_COMPONENTS,
): string {
  const parts = STAGES.filter((stage) => selection[stage].length < catalog[stage].length).map(
    (stage) => `${stage}=${selection[stage].join(",")}`,
  );
  return parts.length > 0 ? `?${parts.join("&")}` : "";
}

/** The pipeline as one readable line. */
export function pipelineLabel(pipeline: Record<Part, string>): string {
  return PARTS.map((part) => pipeline[part])
    .filter((name) => name !== NO_EMBEDDER && name !== NO_RERANKER)
    .join(" → ");
}

/** Tells pipelines apart by what they are made of, whatever their place in the grid. */
export function pipelineKey(pipeline: Record<Part, string>): string {
  return PARTS.map((part) => pipeline[part]).join(" ");
}
