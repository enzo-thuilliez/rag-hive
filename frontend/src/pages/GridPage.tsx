import { useState } from "react";
import { Link, useSearchParams } from "react-router";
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

const ROADMAP_URL = "https://github.com/enzo-thuilliez/rag-hive/milestones";

const STAGE_TEXT: Record<Stage, string> = {
  parser: "Parse",
  chunker: "Chunk",
  embedder: "Embed",
  retriever: "Retrieve",
};

function PipelineComb({ pipelines, focus }: { pipelines: Pipeline[]; focus: string | null }) {
  const [ref, width] = useWidth();
  const [hovered, setHovered] = useState<string | null>(null);
  const layout = hexLayout(pipelines.length, width, width < 600 ? 44 : 74, 4);
  const shown = pipelines.find(({ id }) => id === hovered);
  return (
    <section className="grid-comb">
      <p>
        {shown ? pipelineLabel(shown) : "One cell per pipeline. Every combination gets tested."}
      </p>
      <div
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

/** Landing page: pick components on the hive and watch the grid of pipelines grow. */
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
            A RAG system rests on four choices. Open the hive, pick the candidates, and test every
            combination against the same questions.
          </p>
          <Link className="cta" to={`/runs/${DEMO_RUN_ID}/map${search}`}>
            Simulate {pipelines.length} {pipelines.length === 1 ? "pipeline" : "pipelines"}
          </Link>
          <p className="hero-note">
            Simulated, with made-up scores: the backend can&apos;t run pipelines or take your PDF
            yet. <a href={ROADMAP_URL}>See what&apos;s next</a>
          </p>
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
      <PipelineComb pipelines={pipelines} focus={focus} />
    </div>
  );
}
