import { Link } from "react-router";
import { ApiError } from "../../api/client";
import { explain } from "../../lib/problem";
import { duration } from "../../lib/duration";
import type { RunState } from "../../lib/runState";
import { Bee } from "../Bee";
import { CopyCommand } from "../CopyCommand";
import { Elapsed, type RunClock } from "./Elapsed";
import { countWorkers, nowSentence, STAGE_INFO, type StageView } from "./stages";

interface NowPanelProps {
  state: RunState;
  stages: readonly StageView[];
  current: number;
  clock: RunClock;
  resultsTo: string;
  /** Shows an agent in the inspector. */
  onSelect: (id: string) => void;
}

function took({ startedAt, lastAt }: RunState): string {
  const seconds = startedAt === null || lastAt === null ? 0 : (lastAt - startedAt) / 1000;
  return seconds < 1 ? "under 1 s" : duration(seconds);
}

/** Reason the backend gives when it was closed during a run (`runs/store.py`). */
const INTERRUPTED = "the backend stopped before the end of the run";

/** How the pipelines had fared when the run ended early. */
function reached(state: RunState): string {
  const { total, done } = countWorkers(state);
  if (total === 0) return "No pipeline had been chosen yet.";
  return `${String(done)} of ${String(total)} pipelines were done.`;
}

function Stopped({ state, stages, current, onSelect }: NowPanelProps) {
  const { fatal } = state;
  if (!fatal)
    return (
      <div className="run-cancelled">
        <p>
          You stopped this run after {took(state)}. {reached(state)} There is no ranking for it.
        </p>
        <Link className="btn btn-honey" to="/">
          Start another run
        </Link>
      </div>
    );
  const { command } = explain(new ApiError(fatal.detail, 409));
  const next = stages[current + 1];
  const label = stages.find(({ agent }) => agent === fatal.agent)?.label ?? fatal.agent;
  return (
    <div className="problem run-problem">
      <span className="problem-mark" aria-hidden="true" />
      <div className="problem-text">
        <p role="alert" className="run-reason">
          <b>{label}</b>: {fatal.detail}
        </p>
        <p>
          The run went on for {took(state)}. {reached(state)}{" "}
          {next && `The steps after this one need its work, so they never began and `}
          {next ? "there is no ranking." : "There is no ranking."}
        </p>
        <p>
          {command === null
            ? fatal.detail === INTERRUPTED
              ? "Nothing is wrong with your document. Keep the backend open and start the run again."
              : "Fix what the message points at, then start the run again."
            : "Run this in the repository, then start the run again."}
        </p>
        {command !== null && <CopyCommand command={command} />}
        <div className="problem-ways">
          <Link className="btn btn-honey" to="/">
            Start again
          </Link>
          <button
            type="button"
            className="text-button"
            onClick={() => {
              onSelect(fatal.id);
            }}
          >
            See its last steps
          </button>
        </div>
      </div>
    </div>
  );
}

/** What is happening right now and what comes next; at the end, how it went and the way on. */
export function NowPanel(props: NowPanelProps) {
  const { state, stages, current, clock, resultsTo } = props;
  const stage = stages[current];
  if (state.fatal || state.cancelled) return <Stopped {...props} />;
  if (state.ended) {
    const { total, failed } = countWorkers(state);
    return (
      <div className="run-over">
        <span className="run-over-bee">
          <Bee />
        </span>
        <div>
          <p className="run-over-best">{state.agents.get("reporter")?.detail}</p>
          <p>
            {total} pipelines tried in {took(state)}
            {failed > 0 && `, ${String(failed)} failed`}.
          </p>
        </div>
        <Link className="btn run-over-link" to={resultsTo}>
          See results
        </Link>
      </div>
    );
  }
  const next = stages[current + 1];
  return (
    <div className="now">
      <p className="now-sentence">{nowSentence(state, stage)}</p>
      <p className="now-next">
        {next ? `Next: ${STAGE_INFO[next.agent].next}.` : "This is the last step."}
      </p>
      {state.startedAt !== null && (
        <p className="now-time">
          <span>Running for</span>{" "}
          <Elapsed since={state.startedAt} until={null} lastAt={state.lastAt} clock={clock} />
        </p>
      )}
    </div>
  );
}
