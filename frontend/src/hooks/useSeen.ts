import { useCallback, useState } from "react";

/**
 * Whether an element has come into view yet, to play its entrance when someone can see it.
 *
 * Attach the returned ref. Until then the element should simply look finished: nothing may stay
 * hidden because an entrance never came.
 */
export function useSeen(): [(element: HTMLElement | null) => void, boolean] {
  const [seen, setSeen] = useState(false);
  const ref = useCallback((element: HTMLElement | null) => {
    if (!element || typeof IntersectionObserver === "undefined") return;
    const observer = new IntersectionObserver((entries) => {
      if (!entries.some(({ isIntersecting }) => isIntersecting)) return;
      setSeen(true);
      observer.disconnect();
    });
    observer.observe(element);
    return () => {
      observer.disconnect();
    };
  }, []);
  return [ref, seen];
}
