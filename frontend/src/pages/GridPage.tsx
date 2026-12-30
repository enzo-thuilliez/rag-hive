import { useState } from "react";
import { Link, useSearchParams } from "react-router";
import { getDocuments } from "../api/client";
import { getComponents, type ComponentItem, type ComponentsResponse } from "../api/components";
import { useComb } from "../comb/scene";
import { ProblemPanel } from "../components/ProblemPanel";
import { RunList } from "../components/RunList";
import { Headline } from "../components/start/Headline";
import { Hive, type Boxes } from "../components/start/Hive";
import { PipelineComb } from "../components/start/PipelineComb";
import { RunSteps } from "../components/start/RunSteps";
import { SimulatedStart } from "../components/start/SimulatedStart";
import { useLoad } from "../components/start/useLoad";
import { useRunList } from "../components/start/useRunList";
import { StartRun } from "../components/StartRun";
import { DEMO_RUN_ID } from "../demo/demoRun";
import {
  buildPipelines,
  fullSelection,
  PLANNED_COMPONENTS,
  selectionFromParams,
  selectionToSearch,
  toggleComponent,
  type Part,
  type Stage,
} from "../lib/grid";
import { isUnreachable } from "../lib/problem";
import { byStage, chosenComponents, realPipelines, usableCatalog } from "../lib/realGrid";

function planned(stage: Stage): Boxes[Stage] {
  return PLANNED_COMPONENTS[stage].map((name) => ({ name, summary: "", missing: null }));
}

/** The hive of the simulated run, where everything runs. */
const PLANNED_BOXES: Boxes = {
  parser: planned("parser"),
  chunker: planned("chunker"),
  embedder: planned("embedder"),
  retriever: planned("retriever"),
  reranker: [],
};

function boxesOf(components: ComponentsResponse): Boxes {
  const frames = (items: readonly ComponentItem[]) => {
    // Those that can run come first.
    const sorted = items.toSorted(
      (a, b) => Number(a.missing !== null) - Number(b.missing !== null),
    );
    return sorted.map(({ name, summary, missing }) => ({
      name,
      // Docstrings of the backend come with backquotes.
      summary: summary.replaceAll("`", ""),
      missing,
    }));
  };
  const { parser, chunker, embedder, retriever } = byStage(components);
  return {
    parser: frames(parser),
    chunker: frames(chunker),
    embedder: frames(embedder),
    retriever: frames(retriever),
    reranker: frames(components.rerankers),
  };
}

function counted(count: number): string {
  return `${String(count)} ${count === 1 ? "pipeline" : "pipelines"}`;
}

/**
 * Landing page: choose a document, switch components on in the hive, start a run. Without a
 * backend, the hive holds the components of the simulated run instead.
 */
export function GridPage() {
  useComb("sulphur");
  const [params, setParams] = useSearchParams();
  const [focus, setFocus] = useState<string | null>(null);
  const documents = useLoad(getDocuments);
  const loaded = useLoad(getComponents);
  const runs = useRunList();

  const components = loaded.data;
  const simulated = components === null && isUnreachable(loaded.error);
  const broken = components === null && !simulated && loaded.error !== null;

  const catalog = components ? usableCatalog(components) : PLANNED_COMPONENTS;
  const selection = selectionFromParams(params, catalog);
  const rerankers = (components?.rerankers ?? [])
    .filter(({ missing }) => missing === null)
    .map(({ name }) => name);
  const wanted = (params.get("reranker") ?? "").split(",");
  const chosenRerankers = rerankers.filter((name) => wanted.includes(name));

  const toggle = (part: Part, name: string) => {
    const stage = part === "reranker" ? null : part;
    const next = stage ? toggleComponent(selection, stage, name, catalog) : selection;
    const names = stage
      ? chosenRerankers
      : rerankers.filter((other) => chosenRerankers.includes(other) !== (other === name));
    const search = new URLSearchParams(selectionToSearch(next, catalog));
    if (names.length > 0) search.set("reranker", names.join(","));
    const document = params.get("document");
    if (document !== null) search.set("document", document);
    setParams(search, { replace: true });
  };

  const pipelines = components
    ? realPipelines(selection, components, chosenRerankers)
    : buildPipelines(selection);
  const possible = components
    ? realPipelines(fullSelection(catalog), components, rerankers)
    : buildPipelines(fullSelection());
  const count = counted(pipelines.length);
  const simulation = `/runs/${DEMO_RUN_ID}/map`;

  const hive = broken ? (
    <div className="hive-broken">
      <ProblemPanel error={loaded.error} onRetry={loaded.reload} />
    </div>
  ) : (
    <Hive
      boxes={components ? boxesOf(components) : simulated ? PLANNED_BOXES : null}
      chosen={{ ...selection, reranker: chosenRerankers }}
      count={pipelines.length}
      onToggle={toggle}
      onFocus={setFocus}
      onCheck={loaded.reload}
      checking={loaded.loading}
    />
  );

  return (
    <div className="grid-page">
      <title>RAG Hive</title>
      <section className="hero">
        <Headline />
        <RunSteps />
        {simulated ? (
          <SimulatedStart to={simulation + selectionToSearch(selection)} count={count}>
            {hive}
          </SimulatedStart>
        ) : (
          <StartRun
            documents={documents}
            components={components && chosenComponents(selection, catalog, chosenRerankers)}
            running={runs.data?.find(({ status }) => status === "running") ?? null}
            onRefused={runs.reload}
          >
            {hive}
          </StartRun>
        )}
      </section>
      {(components !== null || simulated) && (
        <PipelineComb
          possible={possible}
          pipelines={pipelines}
          focus={focus}
          text={
            components
              ? `The hive holds ${count}. The Planner picks among them, for the document.`
              : `The simulated run plays ${count}.`
          }
        >
          {components && (
            <Link className="btn btn-line" to={simulation}>
              Watch a simulated run
            </Link>
          )}
        </PipelineComb>
      )}
      <RunList
        runs={runs.data}
        titles={new Map(documents.data?.map(({ id, title }) => [id, title]))}
      />
    </div>
  );
}
