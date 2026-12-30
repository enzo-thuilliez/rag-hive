import { useEffect, useRef, useState } from "react";
import type { TimedEvent } from "../../demo/demoRun";
import { duration } from "../../lib/duration";
import { STAGE_INFO } from "./stages";

const TICK_MS = 100;
/** Most time one tick may cover: a tab left in the background doesn't skip ahead. */
const MOST_MS = 250;
/** How far an arrow key goes. */
const KEY_MS = 1000;

interface PlayerProps {
  script: readonly TimedEvent[];
  /**
   * Called with the number of events that have happened, each time it changes. `jumped` tells a
   * move by hand from time passing.
   */
  onMove: (count: number, jumped: boolean) => void;
}

/** Plays a scripted run: pause, speed, and a track to go to any moment. */
export function Player({ script, onMove }: PlayerProps) {
  const length = Math.ceil((script.at(-1)?.at ?? 0) / TICK_MS) * TICK_MS;
  const [clock, setClock] = useState(0);
  const [paused, setPaused] = useState(false);
  const [speed, setSpeed] = useState<1 | 4>(1);
  const now = useRef(0);
  const shown = useRef(0);
  const over = clock >= length;

  const happened = (at: number) => script.filter((event) => event.at <= at).length;

  useEffect(() => {
    if (paused || over) return;
    let last = performance.now();
    const timer = window.setInterval(() => {
      const time = performance.now();
      now.current = Math.min(now.current + Math.min(time - last, MOST_MS) * speed, length);
      last = time;
      setClock(now.current);
      const count = script.filter((event) => event.at <= now.current).length;
      if (count !== shown.current) onMove(count, false);
      shown.current = count;
    }, TICK_MS);
    return () => {
      window.clearInterval(timer);
    };
  }, [paused, over, speed, length, script, onMove]);

  const goTo = (at: number) => {
    now.current = Math.min(length, Math.max(0, at));
    shown.current = happened(now.current);
    setClock(now.current);
    onMove(shown.current, true);
  };

  // Where each step begins, marked under the track.
  const starts = script.filter(
    ({ event }, index) =>
      event.type === "agent_started" &&
      script.findIndex(
        (one) => one.event.type === "agent_started" && one.event.agent === event.agent,
      ) === index,
  );
  const step = starts.findLast(({ at }) => at <= clock)?.event.agent;
  const share = (at: number) => `${String((at / length) * 100)}%`;
  const action = over ? "Replay" : paused ? "Play" : "Pause";

  return (
    <div className="player">
      <button
        type="button"
        className="player-play"
        aria-label={action}
        title={action}
        onClick={() => {
          if (over) goTo(0);
          setPaused(over ? false : !paused);
        }}
      >
        <svg viewBox="0 0 24 24" aria-hidden="true">
          <path
            d={
              over
                ? "M12 5V1L6 6l6 5V7a6 6 0 1 1-6 6H4a8 8 0 1 0 8-8Z"
                : paused
                  ? "m8 4 13 8-13 8Z"
                  : "M6 4h4v16H6ZM14 4h4v16h-4Z"
            }
          />
        </svg>
      </button>
      <div className="player-track">
        <input
          type="range"
          aria-label="Position in the run"
          aria-valuetext={`${duration(clock / 1000)}${step ? `, ${STAGE_INFO[step].step}` : ""}`}
          min={0}
          max={length}
          step={TICK_MS}
          value={clock}
          style={{ backgroundSize: `${share(clock)} 100%` }}
          onChange={(event) => {
            goTo(Number(event.target.value));
          }}
          onKeyDown={(event) => {
            const way = { ArrowLeft: -1, ArrowDown: -1, ArrowRight: 1, ArrowUp: 1 }[event.key];
            if (way === undefined) return;
            event.preventDefault();
            goTo(clock + way * KEY_MS);
          }}
        />
        <span className="player-marks" aria-hidden="true">
          {starts.map(({ at, event }) => (
            <i
              key={event.seq}
              className={at <= clock ? "past" : undefined}
              style={{ left: share(at) }}
            />
          ))}
        </span>
      </div>
      <span className="player-time">
        {Math.floor(clock / 1000)} / {duration(length / 1000)}
      </span>
      <button
        type="button"
        className="btn btn-line btn-small player-speed"
        aria-label={`Playback speed ${String(speed)} times`}
        onClick={() => {
          setSpeed(speed === 1 ? 4 : 1);
        }}
      >
        {speed}×
      </button>
    </div>
  );
}
