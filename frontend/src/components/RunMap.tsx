import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import type { AgentEvent } from "../api/events";
import type { RunGraph } from "../api/graph";
import { useComb } from "../comb/scene";
import { foldEvents, progressOf } from "../lib/runState";
import { toast } from "../toasts/store";
import type { RunClock } from "./map/Elapsed";
import { HiveStage } from "./map/HiveStage";
import { Inspector } from "./map/Inspector";
import { NowPanel } from "./map/NowPanel";
import { currentStage, headline, stageViews } from "./map/stages";
import { StageStrip } from "./map/StageStrip";

interface RunMapProps {
  graph: RunGraph;
  events: readonly AgentEvent[];
  /**
   * `seq` of the first event that happened while the page was watching. What came before, such as
   * the past of a finished run, is shown as it is, without flights nor celebration.
   */
  freshFrom: number;
  clock: RunClock;
  /** Line above the headline, naming the run. */
  runName: ReactNode;
  /** Playback controls or connection state, beside the headline. */
  controls: ReactNode;
  /** Page of the ranking. */
  resultsTo: string;
}

/** The live map: the steps of the run, the colony at work, and an activity log beside it. */
export function RunMap(props: RunMapProps) {
  const { graph, events, freshFrom, clock, runName, controls, resultsTo } = props;
  const [selected, setSelected] = useState<string | null>(null);
  const state = useMemo(() => foldEvents(events), [events]);
  const stages = useMemo(() => stageViews(graph, state), [graph, state]);
  const current = currentStage(stages);
  const stage = stages[current];
  const title = headline(state, stage);
  const fresh = (events.at(-1)?.seq ?? -1) >= freshFrom;
  const body = useRef<HTMLDivElement>(null);
  const panel = useRef<HTMLDivElement>(null);
  useComb("night", progressOf(state));

  const select = useCallback((id: string) => {
    setSelected((now) => (now === id ? null : id));
  }, []);
  const clear = useCallback(() => {
    setSelected(null);
  }, []);

  useEffect(() => {
    if (selected === null) return;
    // On small screens the panel covers the lower half: keep the picked cell above it.
    const cell = body.current?.querySelector('.hex[aria-pressed="true"]');
    if (cell && "scrollIntoView" in cell) cell.scrollIntoView({ block: "nearest" });
    const onKey = ({ key }: KeyboardEvent) => {
      if (key === "Escape") clear();
    };
    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("keydown", onKey);
    };
  }, [selected, clear]);

  // The way to the results is above the map. Whoever has scrolled past it gets a toast.
  const won = state.ended && !state.fatal && !state.cancelled && fresh;
  useEffect(() => {
    if (!won || (panel.current?.getBoundingClientRect().bottom ?? 0) >= 0) return;
    toast(
      {
        kind: "done",
        title: "The ranking is ready",
        action: { label: "See results", to: resultsTo },
      },
      "map-over",
    );
  }, [won, resultsTo]);

  return (
    <section className="map-page">
      <title>{`${title} · RAG Hive`}</title>
      <header className="map-head">
        <div>
          <p>{runName}</p>
          <h1 key={state.ended ? "over" : stage?.agent} className="stretch">
            {title}
          </h1>
        </div>
        {controls}
      </header>
      <StageStrip stages={stages} current={current} state={state} clock={clock} />
      <p className="sr-only" aria-live="polite">
        {state.ended
          ? title
          : stage && `${stage.label}: step ${String(current + 1)} of ${String(stages.length)}`}
      </p>
      <div ref={panel} className={fresh ? "map-now map-now-fresh" : "map-now"}>
        <NowPanel
          state={state}
          stages={stages}
          current={current}
          clock={clock}
          resultsTo={resultsTo}
          onSelect={select}
        />
      </div>
      <div ref={body} className="map-body">
        <HiveStage
          graph={graph}
          state={state}
          stages={stages}
          events={events}
          freshFrom={freshFrom}
          fresh={fresh}
          selected={selected}
          onSelect={select}
        />
        <Inspector
          state={state}
          stages={stages}
          graph={graph}
          events={events}
          selected={selected}
          clock={clock}
          fresh={fresh}
          onSelect={select}
          onClear={clear}
        />
      </div>
    </section>
  );
}
