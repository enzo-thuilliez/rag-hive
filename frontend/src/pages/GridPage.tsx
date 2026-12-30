import { useEffect, useState } from "react";
import { Link, useSearchParams } from "react-router";
import { getComponents, type ComponentsResponse } from "../api/components";
import { useComb } from "../comb/scene";
import { RunList } from "../components/RunList";
import { StartRun } from "../components/StartRun";
import { DEMO_RUN_ID } from "../demo/demoRun";
import { useWidth } from "../hooks/useWidth";
import {
  buildPipelines,
  PLANNED_COMPONENTS,
  PARTS,
  pipelineLabel,
  selectionFromParams,
  selectionToSearch,
  STAGES,
  toggleComponent,
  type Catalog,
  type GridSelection,
  type Part,
  type Pipeline,
  type Stage,
} from "../lib/grid";
import { hexLayout } from "../lib/hexLayout";
import { byStage, chosenComponents, realPipelines, usableCatalog } from "../lib/realGrid";

const STAGE_TEXT: Record<Stage, string> = {
  parser: "Parse",
  chunker: "Chunk",
  embedder: "Embed",
  retriever: "Retrieve",
};

/** Components shown in the hive that can't be switched on, and why. */
type Missing = { stage: Part; name: string; reason: string }[];

interface PipelineCombProps {
  pipelines: Pipeline[];
  focus: string | null;
  /** What the cells are, shown until one is pointed at. */
  text: string;
  /** Address of the simulated run. */
  simulation: string;
  simulationLabel: string;
}

function PipelineComb({ pipelines, focus, text, simulation, simulationLabel }: PipelineCombProps) {
  const [ref, width] = useWidth();
  const [hovered, setHovered] = useState<string | null>(null);
  const layout = hexLayout(pipelines.length, width, width < 600 ? 44 : 74, 4);
  const shown = pipelines.find(({ id }) => id === hovered);
  return (
    <section className="grid-comb">
      <div className="grid-comb-head">
        <p>{shown ? pipelineLabel(shown) : text}</p>
        <Link className="simulate" to={simulation}>
          {simulationLabel}
        </Link>
      </div>
      <div
        className="grid-comb-cells"
        ref={ref}
        aria-hidden="true"
        style={{ height: layout.height }}
        onPointerLeave={() => {
          setHovered(null);
        }}
      >
        {layout.cells.map((cell, index) => {
          const pipeline = pipelines[index];
          if (!pipeline) return null;
          const lit = focus === null || STAGES.some((stage) => pipeline[stage] === focus);
          return (
            <span
              key={pipeline.id}
              className={lit ? "wax wax-lit" : "wax"}
              style={{
                left: cell.x,
                top: cell.y,
                width: layout.cellWidth,
                height: layout.cellHeight,
              }}
              onPointerEnter={() => {
                setHovered(pipeline.id);
              }}
            />
          );
        })}
      </div>
    </section>
  );
}

interface HiveProps {
  catalog: Catalog;
  missing: Missing;
  selection: GridSelection;
  onChange: (selection: GridSelection) => void;
  onFocus: (name: string | null) => void;
  /** The optional rerankers. Empty for the simulated run, which has none. */
  rerankers: readonly string[];
  chosenRerankers: readonly string[];
  onRerankersChange: (names: string[]) => void;
}

/** The dashed frames of components that can't run. */
function MissingFrames({ missing, part }: { missing: Missing; part: Part }) {
  return missing
    .filter(({ stage }) => stage === part)
    .map(({ name, reason }) => (
      <button key={name} type="button" className="hive-missing" disabled title={reason}>
        {name}
      </button>
    ));
}

/** The hive: one box per stage, one frame per component. */
function Hive({
  catalog,
  missing,
  selection,
  onChange,
  onFocus,
  rerankers,
  chosenRerankers,
  onRerankersChange,
}: HiveProps) {
  return (
    <div className="hive">
      <div className="hive-roof" aria-hidden="true" />
      {STAGES.map((stage) => (
        <fieldset key={stage} className={`hive-box hive-${stage}`}>
          <legend>{STAGE_TEXT[stage]}</legend>
          <div className="hive-frames">
            {catalog[stage].map((name) => {
              const on = selection[stage].includes(name);
              const only = on && selection[stage].length === 1;
              return (
                <button
                  key={name}
                  type="button"
                  aria-pressed={on}
                  aria-disabled={only}
                  title={only ? "Each step needs at least one candidate" : undefined}
                  onClick={() => {
                    onChange(toggleComponent(selection, stage, name, catalog));
                  }}
                  onPointerEnter={() => {
                    onFocus(on ? name : null);
                  }}
                  onPointerLeave={() => {
                    onFocus(null);
                  }}
                >
                  {name}
                </button>
              );
            })}
            <MissingFrames missing={missing} part={stage} />
          </div>
        </fieldset>
      ))}
      {(rerankers.length > 0 || missing.some(({ stage }) => stage === "reranker")) && (
        <fieldset className="hive-box hive-reranker">
          <legend>Rerank</legend>
          <div className="hive-frames">
            {rerankers.map((name) => (
              <button
                key={name}
                type="button"
                aria-pressed={chosenRerankers.includes(name)}
                title="Optional: each pipeline then runs without it and with it"
                onClick={() => {
                  onRerankersChange(
                    rerankers.filter(
                      (other) => chosenRerankers.includes(other) !== (other === name),
                    ),
                  );
                }}
              >
                {name}
              </button>
            ))}
            <MissingFrames missing={missing} part="reranker" />
          </div>
        </fieldset>
      )}
      <div className="hive-floor" aria-hidden="true" />
      {missing.length > 0 && (
        <details className="hive-reasons">
          <summary>
            {missing.length} {missing.length === 1 ? "component" : "components"} can&apos;t run here
          </summary>
          <ul>
            {missing.map(({ stage, name, reason }) => (
              <li key={`${stage} ${name}`}>
                <b>{name}</b> {reason.replaceAll("`", "")}
              </li>
            ))}
          </ul>
        </details>
      )}
    </div>
  );
}

function count(pipelines: readonly Pipeline[]): string {
  return `${String(pipelines.length)} ${pipelines.length === 1 ? "pipeline" : "pipelines"}`;
}

function missingFrom(components: ComponentsResponse): Missing {
  const items = { ...byStage(components), reranker: components.rerankers };
  return PARTS.flatMap((stage) =>
    items[stage].flatMap(({ name, missing }) =>
      missing === null ? [] : [{ stage, name, reason: missing }],
    ),
  );
}

/**
 * Landing page: switch components on in the hive and start a run on a document. Without a
 * backend, the hive holds the components of the simulated run instead.
 */
export function GridPage() {
  useComb("sulphur");
  const [params, setParams] = useSearchParams();
  const [components, setComponents] = useState<ComponentsResponse | null>(null);
  const [focus, setFocus] = useState<string | null>(null);

  useEffect(() => {
    const controller = new AbortController();
    // The form says when the backend can't be reached.
    getComponents(controller.signal).then(setComponents, () => undefined);
    return () => {
      controller.abort();
    };
  }, []);

  const catalog = components ? usableCatalog(components) : PLANNED_COMPONENTS;
  const selection = selectionFromParams(params, catalog);
  const rerankers = (components?.rerankers ?? [])
    .filter(({ missing }) => missing === null)
    .map(({ name }) => name);
  const wanted = (params.get("reranker") ?? "").split(",");
  const chosenRerankers = rerankers.filter((name) => wanted.includes(name));
  const update = (next: GridSelection, names: string[]) => {
    const search = new URLSearchParams(selectionToSearch(next, catalog));
    if (names.length > 0) search.set("reranker", names.join(","));
    setParams(search, { replace: true });
  };
  const pipelines = components
    ? realPipelines(selection, components, chosenRerankers)
    : buildPipelines(selection);
  const simulation = `/runs/${DEMO_RUN_ID}/map`;

  return (
    <div className="grid-page">
      <title>RAG Hive</title>
      <section className="hero">
        <div className="hero-text">
          <h1>Which pipeline reads your PDF best?</h1>
          <p>
            A RAG system rests on four choices: how to parse, chunk, embed and retrieve. Give the
            hive a document and it tests the combinations against the same questions.
          </p>
          <StartRun
            components={components && chosenComponents(selection, catalog, chosenRerankers)}
          />
        </div>
        <Hive
          catalog={catalog}
          missing={components ? missingFrom(components) : []}
          selection={selection}
          onChange={(next) => {
            update(next, chosenRerankers);
          }}
          onFocus={setFocus}
          rerankers={rerankers}
          chosenRerankers={chosenRerankers}
          onRerankersChange={(names) => {
            update(selection, names);
          }}
        />
      </section>
      <RunList />
      <PipelineComb
        pipelines={pipelines}
        focus={focus}
        text={
          components
            ? `The hive holds ${count(pipelines)}. The Planner picks among them, for the document.`
            : "No backend at hand? Pick components in the hive and watch a simulated run, with made-up scores."
        }
        simulation={components ? simulation : simulation + selectionToSearch(selection)}
        simulationLabel={components ? "Watch a simulated run" : `Simulate ${count(pipelines)}`}
      />
    </div>
  );
}
