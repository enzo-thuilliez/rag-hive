import { useState } from "react";
import { Link, useSearchParams } from "react-router";
import { RunList } from "../components/RunList";
import { StartRun } from "../components/StartRun";
import { DEMO_RUN_ID } from "../demo/demoRun";
import { useGridSelection } from "../hooks/useGridSelection";
import { useWidth } from "../hooks/useWidth";
import {
  buildPipelines,
  PLANNED_COMPONENTS,
  pipelineLabel,
  selectionToSearch,
  STAGES,
  toggleComponent,
  type Pipeline,
  type Stage,
} from "../lib/grid";
import { hexLayout } from "../lib/hexLayout";

const STAGE_TEXT: Record<Stage, string> = {
  parser: "Parse",
  chunker: "Chunk",
  embedder: "Embed",
  retriever: "Retrieve",
};

interface PipelineCombProps {
  pipelines: Pipeline[];
  focus: string | null;
  /** Address of the simulated run on these pipelines. */
  simulation: string;
}

function PipelineComb({ pipelines, focus, simulation }: PipelineCombProps) {
  const [ref, width] = useWidth();
  const [hovered, setHovered] = useState<string | null>(null);
  const layout = hexLayout(pipelines.length, width, width < 600 ? 44 : 74, 4);
  const shown = pipelines.find(({ id }) => id === hovered);
  return (
    <section className="grid-comb">
      <div className="grid-comb-head">
        <p>
          {shown
            ? pipelineLabel(shown)
            : "No backend at hand? Pick components in the hive and watch a simulated run, with made-up scores."}
        </p>
        <Link className="simulate" to={simulation}>
          Simulate {pipelines.length} {pipelines.length === 1 ? "pipeline" : "pipelines"}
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

/** Landing page: start a run on a document, or pick components on the hive and simulate one. */
export function GridPage() {
  const [, setParams] = useSearchParams();
  const selection = useGridSelection();
  const [focus, setFocus] = useState<string | null>(null);
  const pipelines = buildPipelines(selection);
  const search = selectionToSearch(selection);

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
          <StartRun />
        </div>
        <div className="hive">
          <div className="hive-roof" aria-hidden="true" />
          {STAGES.map((stage) => (
            <fieldset key={stage} className={`hive-box hive-${stage}`}>
              <legend>{STAGE_TEXT[stage]}</legend>
              <div className="hive-frames">
                {PLANNED_COMPONENTS[stage].map((name) => {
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
                        const next = toggleComponent(selection, stage, name);
                        setParams(new URLSearchParams(selectionToSearch(next)), { replace: true });
                      }}
                      onPointerEnter={() => {
                        setFocus(on ? name : null);
                      }}
                      onPointerLeave={() => {
                        setFocus(null);
                      }}
                    >
                      {name}
                    </button>
                  );
                })}
              </div>
            </fieldset>
          ))}
          <div className="hive-floor" aria-hidden="true" />
        </div>
      </section>
      <RunList />
      <PipelineComb
        pipelines={pipelines}
        focus={focus}
        simulation={`/runs/${DEMO_RUN_ID}/map${search}`}
      />
    </div>
  );
}
