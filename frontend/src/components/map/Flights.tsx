import { useEffect, useRef } from "react";
import type { AgentEvent } from "../../api/events";
import { ripple } from "../../comb/scene";
import { hash01 } from "../../lib/random";
import { flightOf, isTerminal } from "../../lib/runState";
import { Bee } from "../Bee";
import { centre, type HiveLayout, type Point } from "./hiveLayout";

/** Most bees in the air at once. More would only be noise, and each one costs. */
const FLYING = 10;
/** Bees that leave the comb together at the end. */
const SWARM = 20;
const SAMPLES = 16;

interface Trip {
  from: Point;
  to: Point;
  /** Sideways bulge of the path, as a share of its length. */
  bend: number;
  duration: number;
  delay?: number;
  /** Leave the picture instead of landing. */
  away?: boolean;
}

/**
 * Send a bee along a curve. The curve is sampled into plain transforms, which the browser plays
 * without the main thread, unlike `offset-path`.
 */
function fly(bee: HTMLElement, { from, to, bend, duration, delay = 0, away = false }: Trip): void {
  const dx = to.x - from.x;
  const dy = to.y - from.y;
  const control = { x: from.x + dx / 2 - dy * bend, y: from.y + dy / 2 + dx * bend };
  let heading = 0;
  const frames = Array.from({ length: SAMPLES + 1 }, (_, index) => {
    const t = index / SAMPLES;
    const on = (a: number, b: number, c: number) =>
      (1 - t) ** 2 * a + 2 * (1 - t) * t * b + t ** 2 * c;
    const slope = (a: number, b: number, c: number) => (1 - t) * (b - a) + t * (c - b);
    const x = on(from.x, control.x, to.x);
    const y = on(from.y, control.y, to.y);
    const angle =
      (Math.atan2(slope(from.y, control.y, to.y), slope(from.x, control.x, to.x)) * 180) / Math.PI;
    // Turn the short way round.
    heading = index === 0 ? angle : heading + ((((angle - heading) % 360) + 540) % 360) - 180;
    // Small on the comb, large in the air: the only sign of height seen from above.
    const lift = away ? 0.6 + t : 0.55 + 0.6 * Math.sin(Math.PI * t);
    return {
      visibility: "visible",
      opacity: t === 0 || (t === 1 && !away) ? 0 : 1,
      transform: `translate(${x.toFixed(1)}px, ${y.toFixed(1)}px) translate(-50%, -50%) rotate(${heading.toFixed(1)}deg) scale(${lift.toFixed(2)})`,
    };
  });
  bee.animate(frames, { duration, delay, easing: "cubic-bezier(0.45, 0.1, 0.4, 1)" });
}

/** What moves a bee now. Test environments have no animations at all. */
const moving = (bee: Element) => ("getAnimations" in bee ? bee.getAnimations() : []);
const idle = (bee: Element) => moving(bee).length === 0;

function canFly(): boolean {
  return (
    "animate" in Element.prototype &&
    !window.matchMedia("(prefers-reduced-motion: reduce)").matches &&
    !document.hidden
  );
}

interface FlightsProps {
  events: readonly AgentEvent[];
  /** First event that happened while the page was watching. Earlier ones move nothing. */
  freshFrom: number;
  layout: HiveLayout;
}

/**
 * The bees between the agents. The layer keeps a fixed set of them and moves them from outside
 * React, so a busy run renders nothing here.
 */
export function Flights({ events, freshFrom, layout }: FlightsProps) {
  const layer = useRef<HTMLDivElement>(null);
  const flown = useRef({ freshFrom, seq: freshFrom - 1 });
  const timers = useRef<number[]>([]);

  useEffect(() => {
    // A jump in the run: start counting again from there.
    if (flown.current.freshFrom !== freshFrom) {
      flown.current = { freshFrom, seq: freshFrom - 1 };
      for (const bee of layer.current?.children ?? [])
        for (const flight of moving(bee)) flight.cancel();
    }
    const fresh = events.filter(({ seq }) => seq > flown.current.seq);
    flown.current.seq = Math.max(flown.current.seq, fresh.at(-1)?.seq ?? -1);
    if (!layer.current || fresh.length === 0 || !canFly()) return;
    const bees = [...layer.current.children] as HTMLElement[];
    const cells = new Map([
      ...layout.agents,
      ...layout.workers.map((cell) => [cell.id, cell] as const),
    ]);

    for (const event of fresh) {
      const flight = flightOf(event);
      const from = flight && cells.get(flight.from);
      const to = flight && cells.get(flight.to);
      const bee = bees.slice(0, FLYING).find(idle);
      if (!from || !to || !bee) continue;
      bee.classList.toggle("flier-loaded", flight.loaded);
      const start = centre(from);
      const end = centre(to);
      const length = Math.hypot(end.x - start.x, end.y - start.y);
      const dice = hash01(`flight:${String(event.seq)}`);
      fly(bee, {
        from: start,
        to: end,
        bend: (dice > 0.5 ? 1 : -1) * (0.14 + dice * 0.16),
        duration: Math.min(1500, 750 + length * 0.9),
      });
    }

    // The end, seen as it happens: honey ripples through the comb and the colony takes off.
    if (!fresh.some((event) => isTerminal(event) && event.type === "result")) return;
    const box = layer.current.getBoundingClientRect();
    const { comb, workers } = layout;
    const heart = { x: comb.x + comb.width / 2, y: comb.y + comb.height / 2 };
    timers.current = [0, 260, 560, 900].map((wait, index) =>
      window.setTimeout(() => {
        const cell = workers[Math.floor(hash01(`ripple:${String(index)}`) * workers.length)];
        const { x, y } = index === 0 || !cell ? heart : centre(cell);
        ripple(box.left + x, box.top + y);
      }, wait),
    );
    bees.slice(FLYING).forEach((bee, index) => {
      const dice = (what: string) => hash01(`swarm:${what}:${String(index)}`);
      const cell = workers[Math.floor(dice("cell") * workers.length)];
      const from = cell ? centre(cell) : heart;
      fly(bee, {
        from,
        to: { x: from.x + (dice("x") - 0.5) * layout.width, y: -box.top - 160 },
        bend: (dice("bend") - 0.5) * 0.9,
        duration: 1700 + dice("pace") * 1100,
        delay: dice("delay") * 900,
        away: true,
      });
    });
  }, [events, freshFrom, layout]);

  useEffect(
    () => () => {
      for (const timer of timers.current) window.clearTimeout(timer);
    },
    [],
  );

  return (
    <div ref={layer} className="flights" aria-hidden="true">
      {Array.from({ length: FLYING + SWARM }, (_, index) => (
        <span key={index} className="flier">
          <Bee />
          <i />
        </span>
      ))}
    </div>
  );
}
