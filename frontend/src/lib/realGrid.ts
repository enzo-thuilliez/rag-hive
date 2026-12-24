/** The grid of a real run: the backend's components, and what the person switched on. */
import type { ChosenComponents } from "../api/client";
import type { ComponentItem, ComponentsResponse } from "../api/components";
import { NO_EMBEDDER, STAGES, type Catalog, type GridSelection, type Pipeline } from "./grid";
import type { Stage } from "./grid";

/** The backend's components, by stage. */
export function byStage(components: ComponentsResponse): Record<Stage, readonly ComponentItem[]> {
  return {
    parser: components.parsers,
    chunker: components.chunkers,
    embedder: components.embedders,
    retriever: components.retrievers,
  };
}

/** The names of those that can run. */
export function usableCatalog(components: ComponentsResponse): Catalog {
  const items = byStage(components);
  const usable = (stage: Stage) =>
    items[stage].filter(({ missing }) => missing === null).map(({ name }) => name);
  return {
    parser: usable("parser"),
    chunker: usable("chunker"),
    embedder: usable("embedder"),
    retriever: usable("retriever"),
  };
}

/** Every pipeline the Planner could pick, as the backend would combine them. */
export function realPipelines(
  selection: GridSelection,
  { retrievers }: ComponentsResponse,
): Pipeline[] {
  const on = retrievers.filter(({ name }) => selection.retriever.includes(name));
  const pipelines: Pipeline[] = [];
  for (const parser of selection.parser)
    for (const chunker of selection.chunker)
      for (const { name, onlyWith, usesEmbeddings } of on) {
        if (onlyWith !== null && onlyWith !== chunker) continue;
        pipelines.push({
          id: `cfg-${String(pipelines.length + 1)}`,
          parser,
          chunker,
          embedder: usesEmbeddings ? (selection.embedder[0] ?? NO_EMBEDDER) : NO_EMBEDDER,
          retriever: name,
        });
      }
  return pipelines;
}

/** What to send to the backend, or `null` when everything that can run is on. */
export function chosenComponents(
  selection: GridSelection,
  catalog: Catalog,
): ChosenComponents | null {
  if (STAGES.every((stage) => selection[stage].length === catalog[stage].length)) return null;
  return {
    parsers: selection.parser,
    chunkers: selection.chunker,
    retrievers: selection.retriever,
  };
}
