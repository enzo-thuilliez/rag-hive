import type { CSSProperties } from "react";
import { Bee } from "../components/Bee";

/** Angles in degrees, unevenly spread so that it reads as a swarm and not as a star. */
const ANGLES = [-164, -131, -104, -72, -47, -18, 9, 41, 78, 112, 149, 176];

/** The hive wakes: bees leave from a point of the window, over the page that is arriving. */
export function Swarm({ x, y, onGone }: { x: number; y: number; onGone: () => void }) {
  return (
    <div className="swarm" style={{ left: x, top: y }} aria-hidden="true">
      {ANGLES.map((angle, index) => (
        <span
          key={angle}
          style={{ "--angle": `${String(angle)}deg`, "--i": index % 4 } as CSSProperties}
          onAnimationEnd={(event) => {
            // The last ones to leave. The wings' own animation never ends.
            if (index === ANGLES.length - 1 && event.target === event.currentTarget) onGone();
          }}
        >
          <Bee />
        </span>
      ))}
    </div>
  );
}
