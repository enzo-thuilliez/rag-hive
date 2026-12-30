/** What an icon shows inside its hexagon, drawn with strokes on a 24 by 24 grid. */
const GLYPHS = {
  start: "M9 7.4h3.6l2.8 2.8v6.4H9ZM12.4 7.6v2.8h2.8",
  map: "m12 9.6 2.1 1.2v2.4L12 14.4l-2.1-1.2v-2.4ZM12 9.6V6.4M14.1 13.2l2.8 1.6M9.9 13.2l-2.8 1.6",
  results: "M8.4 16v-3M12 16V7.8M15.6 16v-5.4",
  review: "m8.2 12.3 2.7 2.7 5-5.4",
  play: "m10 8.2 5.8 3.8-5.8 3.8Z",
  failed: "m9 9 6 6m0-6-6 6",
  cancelled: "M8.4 12h7.2",
  stop: "M9 9h6v6H9Z",
  copy: "M10.6 10.6h5.6v5.6h-5.6ZM13.4 7.8H7.8v5.6",
  keys: "M7.6 9.4h.1M12 9.4h.1M16.4 9.4h.1M7.6 12.4h.1M12 12.4h.1M16.4 12.4h.1M9.6 15.6h4.8",
  download: "M12 7.6v7M9 11.8l3 3 3-3M8.6 17h6.8",
} as const;

/** The name of an icon. */
export type IconName = keyof typeof GLYPHS;

/** The hive's icons: a sign in a wax cell. `bare` leaves the cell out, for a sign in a real one. */
export function Icon({ name, bare = false }: { name: IconName; bare?: boolean }) {
  return (
    <svg className="icon" viewBox="0 0 24 24" aria-hidden="true">
      {!bare && <path d="m12 1.2 9.35 5.4v10.8L12 22.8l-9.35-5.4V6.6Z" />}
      <path d={GLYPHS[name]} />
    </svg>
  );
}

/** A magnifying glass with a six-sided lens. */
export function FindIcon() {
  return (
    <svg className="icon" viewBox="0 0 24 24" aria-hidden="true">
      <path d="m10.5 2.6 6.9 4v8l-6.9 4-6.9-4v-8ZM16.4 15.6l5 5.4" />
    </svg>
  );
}

const SIDES = [
  "M12 1.6 21 6.8",
  "M21 6.8v10.4",
  "M21 17.2 12 22.4",
  "M12 22.4 3 17.2",
  "M3 17.2V6.8",
  "M3 6.8l9-5.2",
];

/** A run in a hexagon: one side per agent, lit once that agent is done. */
export function StepRing({ done }: { done: number }) {
  return (
    <svg className="icon step-ring" viewBox="0 0 24 24" aria-hidden="true">
      {SIDES.map((side, index) => (
        <path
          key={side}
          d={side}
          className={index < done ? "step-done" : index === done ? "step-now" : undefined}
        />
      ))}
      <path className="step-heart" d="m12 7.4 4 2.3v4.6l-4 2.3-4-2.3V9.7Z" />
    </svg>
  );
}
