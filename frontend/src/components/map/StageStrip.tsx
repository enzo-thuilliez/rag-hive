import type { RunState } from "../../lib/runState";
import { AgentIcon } from "./AgentIcon";
import { Elapsed, type RunClock } from "./Elapsed";
import { countWorkers, STAGE_INFO, STATUS_WORDS, type StageView } from "./stages";

interface StageStripProps {
  stages: readonly StageView[];
  /** Index of the step going on. */
  current: number;
  state: RunState;
  clock: RunClock;
}

/** The six steps of a run, in order, with the time each one took. */
export function StageStrip({ stages, current, state, clock }: StageStripProps) {
  const { total, done, failed } = countWorkers(state);
  return (
    <ol className="stages">
      {stages.map(({ agent, status, startedAt, endedAt }, index) => (
        <li
          key={agent}
          className={`stage stage-${status} ${index === current ? "stage-current" : ""}`}
          aria-current={index === current ? "step" : undefined}
        >
          <span className="stage-mark">
            {status === "done" ? (
              <svg className="agent-icon" viewBox="0 0 24 24" aria-hidden="true">
                <path className="stage-check" d="m5 12.5 5 5 9-11" />
              </svg>
            ) : (
              <AgentIcon agent={agent} />
            )}
          </span>
          <span className="stage-text">
            <b>
              {STAGE_INFO[agent].step}
              {agent === "worker" && total > 0 && (
                <span className="stage-count">
                  {" "}
                  {state.fatal ? done : done + failed} of {total}
                </span>
              )}
            </b>
            <small>
              {startedAt === null || status === "waiting" ? (
                STATUS_WORDS[status]
              ) : (
                <>
                  {status !== "done" && `${STATUS_WORDS[status]}, `}
                  {status === "done" && <span className="sr-only">Done in </span>}
                  <Elapsed since={startedAt} until={endedAt} lastAt={state.lastAt} clock={clock} />
                </>
              )}
            </small>
          </span>
        </li>
      ))}
    </ol>
  );
}
