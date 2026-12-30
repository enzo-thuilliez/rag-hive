import { useLayoutEffect, useRef, type RefObject } from "react";

const GLIDE = "cubic-bezier(0.2, 0.9, 0.25, 1)";

/**
 * Make the children of a list glide to their new place when `order` changes, instead of jumping.
 *
 * Attach the returned ref to the list and give each child a `data-flip` name. A child caught
 * halfway leaves from where it is, so changing one's mind quickly stays smooth.
 */
export function useFlip<T extends HTMLElement>(order: string): RefObject<T | null> {
  const ref = useRef<T>(null);
  const places = useRef<Map<string, number> | null>(null);

  useLayoutEffect(() => {
    const before = places.current;
    const now = new Map<string, number>();
    places.current = now;
    const children = [...(ref.current?.children ?? [])].filter(
      (child): child is HTMLElement => child instanceof HTMLElement && "flip" in child.dataset,
    );
    for (const child of children) now.set(child.dataset.flip ?? "", child.offsetTop);

    // No animations in test environments, none wanted with reduced motion.
    if (!before || typeof ref.current?.animate !== "function") return;
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    for (const child of children) {
      const name = child.dataset.flip ?? "";
      const old = before.get(name);
      const { transform } = getComputedStyle(child);
      const drift = transform === "none" ? 0 : new DOMMatrix(transform).m42;
      for (const running of child.getAnimations()) if (running.id === "flip") running.cancel();
      const shift = old === undefined ? 0 : old + drift - (now.get(name) ?? 0);
      if (old !== undefined && Math.abs(shift) < 1) continue;
      const from =
        old === undefined
          ? { opacity: 0, transform: "translateY(12px)" }
          : { transform: `translateY(${String(shift)}px)` };
      child.animate([from, { transform: "none" }], { id: "flip", duration: 380, easing: GLIDE });
    }
  }, [order]);

  return ref;
}
