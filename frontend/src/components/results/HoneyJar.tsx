import { useEffect, useRef, type CSSProperties } from "react";
import { ripple } from "../../comb/scene";
import { percent } from "../../lib/ranking";

/** When the honey has settled, in milliseconds: `pour` in results.css. */
const POURED = 850;

/**
 * A cell filled with honey up to a score.
 *
 * The number is written twice, light on the empty part and dark on the honey, so it reads at any
 * level. It counts up in CSS; assistive tech gets the final value straight away.
 */
export function HoneyJar({ score, label }: { score: number; label: string }) {
  const ref = useRef<HTMLDivElement>(null);
  // The full cell shakes the comb behind it.
  useEffect(() => {
    const timer = window.setTimeout(() => {
      const box = ref.current?.getBoundingClientRect();
      if (box) ripple(box.x + box.width / 2, box.y + box.height / 2);
    }, POURED);
    return () => {
      window.clearTimeout(timer);
    };
  }, [score]);

  const level = { "--level": score, "--percent": Math.round(score * 100) } as CSSProperties;
  const face = (
    <span className="jar-face">
      <span className="jar-number verdict-score">
        <small>%</small>
      </span>
      <span className="jar-label">{label}</span>
    </span>
  );
  return (
    <div ref={ref} className="jar" style={level}>
      <p className="sr-only">
        {percent(score)}, {label}
      </p>
      <div className="jar-glass" aria-hidden="true">
        <i className="jar-wave" />
        {face}
        <div className="jar-honey">{face}</div>
      </div>
    </div>
  );
}
