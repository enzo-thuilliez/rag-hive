/** Where everything goes on the live map, from the size of the stage alone. */
import type { AgentName } from "../../api/events";
import type { RunGraph } from "../../api/graph";
import { hexLayout } from "../../lib/hexLayout";

/** A point of the stage, in pixels from its top left corner. */
export interface Point {
  x: number;
  y: number;
}

/** A cell of the map. `x` and `y` are its top left corner. */
export interface Place extends Point {
  id: string;
  width: number;
  height: number;
}

/** A channel between two agents. */
export interface Channel {
  id: string;
  source: AgentName;
  target: AgentName;
  /** SVG path data. */
  path: string;
  /** Middle of the channel, and where it heads there, in degrees. */
  middle: Point;
  angle: number;
}

/** The whole map, laid out. */
export interface HiveLayout {
  width: number;
  height: number;
  /** True on narrow stages, where the work runs from top to bottom. */
  vertical: boolean;
  agents: ReadonlyMap<string, Place>;
  workers: readonly Place[];
  /** The box the comb takes, or will take. */
  comb: Omit<Place, "id">;
  channels: readonly Channel[];
}

const HEX_RATIO = Math.sqrt(3) / 2;
/** Below this width the agents go above and below the comb. */
const NARROW = 720;

const clamp = (low: number, value: number, high: number) => Math.min(high, Math.max(low, value));

/** Middle of a cell. */
export function centre({ x, y, width, height }: Omit<Place, "id">): Point {
  return { x: x + width / 2, y: y + height / 2 };
}

function combAt(count: number, width: number, left: number, top: number, vertical: boolean) {
  // Few pipelines get large cells with room for words. Many must fit without much scrolling.
  const target = vertical
    ? clamp(56, width / 5.4, count > 24 ? 78 : 112)
    : count > 30
      ? clamp(64, width * 0.068, 96)
      : count > 12
        ? 88
        : 116;
  const { cells, cellWidth, cellHeight, height } = hexLayout(count, width, target, 6);
  const places = cells.map(({ x, y }, index): Place => ({
    id: `worker-${String(index + 1)}`,
    x: left + x,
    y: top + y,
    width: cellWidth,
    height: cellHeight,
  }));
  return { places, height };
}

function nearest(places: readonly Place[], to: Point, rowWeight: number): Point | null {
  let best: Point | null = null;
  let shortest = Infinity;
  for (const place of places) {
    const at = centre(place);
    // Rather a cell on the same row: a steep channel would cross the other agents.
    const distance = Math.hypot(at.x - to.x, (at.y - to.y) * rowWeight);
    if (distance < shortest) [best, shortest] = [at, distance];
  }
  return best;
}

/** Lay out the agents of `graph` and `workers` cells on a stage `width` pixels wide. */
export function hiveLayout(graph: RunGraph, workers: number, width: number): HiveLayout {
  const split = graph.nodes.findIndex(({ dynamic }) => dynamic);
  const single = graph.nodes.map(({ agent }) => agent);
  const before = split < 0 ? single : single.slice(0, split);
  const after = split < 0 ? [] : single.slice(split + 1);
  const vertical = width < NARROW;

  const agentWidth = vertical ? clamp(74, width * 0.275, 128) : clamp(104, width * 0.115, 140);
  const agentHeight = agentWidth / HEX_RATIO;
  const agents = new Map<string, Place>();
  const put = (id: string, x: number, y: number) => {
    agents.set(id, { id, x, y, width: agentWidth, height: agentHeight });
  };

  let height: number;
  let comb: Omit<Place, "id">;
  let places: Place[];
  if (vertical) {
    // Two flights of stairs, down to the comb and down from it.
    const drop = agentHeight * 0.3;
    const stairs = (group: AgentName[], top: number) => {
      const gap =
        group.length > 1
          ? Math.min((width - group.length * agentWidth) / (group.length - 1), agentWidth * 0.5)
          : 0;
      const taken = group.length * agentWidth + (group.length - 1) * gap;
      group.forEach((id, index) => {
        put(id, (width - taken) / 2 + index * (agentWidth + gap), top + index * drop);
      });
      return top + agentHeight + Math.max(0, group.length - 1) * drop;
    };
    const top = stairs(before, 0) + 34;
    const built = combAt(workers, width, 0, top, true);
    places = built.places;
    comb = { x: 0, y: top, width, height: workers > 0 ? built.height : width < 480 ? 450 : 340 };
    height = stairs(after, top + comb.height + 34);
  } else {
    const shift = agentWidth * 0.62;
    const step = agentHeight * 0.75 + 34;
    const column = agentWidth + shift;
    const tall = (count: number) => agentHeight + Math.max(0, count - 1) * step;
    const left = column + clamp(30, width * 0.05, 90);
    const room = width - 2 * left;
    const built = combAt(workers, room, left, 0, false);
    const combHeight = workers > 0 ? built.height : 360;
    height = Math.max(combHeight, tall(before.length), 430);
    const top = (height - combHeight) / 2;
    places = built.places.map((place) => ({ ...place, y: place.y + top }));
    comb = { x: left, y: top, width: room, height: combHeight };
    const zigzag = (group: AgentName[], x: number) => {
      const start = (height - tall(group.length)) / 2;
      group.forEach((id, index) => {
        put(id, x + (index % 2) * shift, start + index * step);
      });
    };
    zigzag(before, 0);
    zigzag(after, width - column);
  }

  const middleOf = (name: AgentName, from: Point): Point | null => {
    const place = agents.get(name);
    if (place) return centre(place);
    if (places.length > 0) return nearest(places, from, vertical ? 1 : 2);
    if (vertical) return { x: from.x, y: from.y < comb.y ? comb.y : comb.y + comb.height };
    return { x: from.x < comb.x ? comb.x : comb.x + comb.width, y: height / 2 };
  };
  const agentOf = new Map(graph.nodes.map(({ id, agent }) => [id, agent]));
  const channels = graph.edges.flatMap((edge): Channel[] => {
    const source = agentOf.get(edge.source);
    const target = agentOf.get(edge.target);
    if (!source || !target) return [];
    const known = agents.get(source) ?? agents.get(target);
    if (!known) return [];
    const start = middleOf(source, centre(known));
    const end = middleOf(target, centre(known));
    if (!start || !end) return [];
    const at = ({ x, y }: Point) => `${x.toFixed(1)} ${y.toFixed(1)}`;
    return [
      {
        id: edge.id,
        source,
        target,
        path: `M${at(start)}L${at(end)}`,
        middle: { x: (start.x + end.x) / 2, y: (start.y + end.y) / 2 },
        angle: (Math.atan2(end.y - start.y, end.x - start.x) * 180) / Math.PI,
      },
    ];
  });
  return { width, height, vertical, agents, workers: places, comb, channels };
}
