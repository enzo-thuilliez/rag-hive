/** What the living comb behind the app shows. Pages set it, `CombBackground` draws it. */
import { useEffect } from "react";

/** A set of colours for the whole window. */
export type Palette = "sulphur" | "night" | "violet" | "paper";

/** What the comb should look like now. */
export interface CombScene {
  palette: Palette;
  /** How far the honey has risen, from 0 to 1. */
  honey: number;
}

type Listener = () => void;

let scene: CombScene = { palette: "sulphur", honey: 0 };
const listeners = new Set<Listener>();
const rippleListeners = new Set<(x: number, y: number) => void>();

/** The current scene. */
export function getScene(): CombScene {
  return scene;
}

/** Change the scene. The comb gets there by itself, in a wave. */
export function setScene(next: Partial<CombScene>): void {
  const merged = { ...scene, ...next };
  if (merged.palette === scene.palette && merged.honey === scene.honey) return;
  scene = merged;
  // The flat colour under the comb, for browsers that can't draw it.
  document.documentElement.dataset.comb = merged.palette;
  for (const listener of listeners) listener();
}

/** Call `listener` after each change. Returns the function that stops it. */
export function watchScene(listener: Listener): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

/** Send a ripple through the comb from a point of the window, in CSS pixels. */
export function ripple(x: number, y: number): void {
  for (const listener of rippleListeners) listener(x, y);
}

/** Call `listener` for each ripple asked for. Returns the function that stops it. */
export function watchRipples(listener: (x: number, y: number) => void): () => void {
  rippleListeners.add(listener);
  return () => {
    rippleListeners.delete(listener);
  };
}

/** Give the page its colours, and its honey level when it has a progress to show. */
export function useComb(palette: Palette, honey = 0): void {
  useEffect(() => {
    setScene({ palette, honey });
  }, [palette, honey]);
}
