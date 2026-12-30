import { useEffect, useRef } from "react";
import { FRAGMENT, RIPPLES, TRAIL, VERTEX } from "./shader";
import { getScene, watchRipples, watchScene, type Palette } from "./scene";

/** Cell, second tone, joint, warmth, honey. Text over them keeps a contrast of 4.5:1 or more. */
const COLORS: Record<Palette, readonly string[]> = {
  sulphur: ["ffd60a", "ffcd00", "f3bf00", "fff2a6", "ffe763"],
  night: ["2a0f6b", "32167c", "1c0a4a", "5727d2", "4423a0"],
  violet: ["6a2cff", "6126f2", "5419e2", "7d47ff", "5a1fea"],
  paper: ["ffffff", "faf8ff", "ece8f6", "fff2a6", "fff7c9"],
};

const WAVE_SECONDS = 0.6;
/** Slowest frame still smooth enough to keep the comb moving, in milliseconds. */
const SLOW_FRAME = 45;

function rgb(palette: Palette): Float32Array {
  return new Float32Array(
    COLORS[palette].flatMap((hex) =>
      [0, 2, 4].map((at) => parseInt(hex.slice(at, at + 2), 16) / 255),
    ),
  );
}

function compile(gl: WebGL2RenderingContext): WebGLProgram | null {
  const program = gl.createProgram();
  for (const [type, source] of [
    [gl.VERTEX_SHADER, VERTEX],
    [gl.FRAGMENT_SHADER, FRAGMENT],
  ] as const) {
    const shader = gl.createShader(type);
    if (!shader) return null;
    gl.shaderSource(shader, source);
    gl.compileShader(shader);
    gl.attachShader(program, shader);
  }
  gl.linkProgram(program);
  return gl.getProgramParameter(program, gl.LINK_STATUS) ? program : null;
}

/** Draw the comb on `canvas` until the returned function is called. */
function start(canvas: HTMLCanvasElement): () => void {
  // Not `alpha: false`: Chromium then skips what is under the canvas, and can leave a white band.
  const gl = canvas.getContext("webgl2", {
    antialias: false,
    depth: false,
    powerPreference: "low-power",
  });
  const program = gl && compile(gl);
  if (!program) {
    canvas.hidden = true;
    return () => undefined;
  }
  gl.useProgram(program);
  const at = (name: string) => gl.getUniformLocation(program, name);
  const uniforms = {
    size: at("uSize"),
    scale: at("uScale"),
    time: at("uTime"),
    cell: at("uCell"),
    from: at("uFrom"),
    to: at("uTo"),
    wave: at("uWave"),
    origin: at("uOrigin"),
    honey: at("uHoney"),
    trail: at("uTrail"),
    ripples: at("uRipples"),
  };

  const still = window.matchMedia("(prefers-reduced-motion: reduce)");
  const trail = new Float32Array(TRAIL * 3);
  const ripples = new Float32Array(RIPPLES * 3).fill(-1);
  let { palette, honey } = getScene();
  let from = rgb(palette);
  let to = from;
  let wave = 1;
  let origin: [number, number] = [window.innerWidth / 2, 0];
  let pressedAt = -Infinity;
  let time = 0;
  let last = 0;
  let frame = 0;
  let quality = 1;
  /** Too slow to run all the time: only move when there is something to show. */
  let calm = false;
  let slow = 0;
  let nextTrail = 0;
  let nextRipple = 0;

  const resize = () => {
    const { clientWidth: width, clientHeight: height } = canvas;
    const ratio = Math.min(window.devicePixelRatio, 1.5);
    // Never more than about two million pixels, whatever the screen.
    const scale = Math.min(ratio, Math.sqrt(2_000_000 / (width * height))) * quality;
    canvas.width = Math.round(width * scale);
    canvas.height = Math.round(height * scale);
    gl.viewport(0, 0, canvas.width, canvas.height);
    gl.uniform2f(uniforms.size, width, height);
    gl.uniform1f(uniforms.scale, canvas.height / height);
    gl.uniform1f(uniforms.cell, width < 700 ? 46 : 62);
  };

  const draw = (now: number) => {
    frame = 0;
    const gap = now - last;
    last = now;
    const step = Math.min(gap, 60) / 1000;
    time += step;
    wave = Math.min(1, wave + step / WAVE_SECONDS);
    const target = getScene().honey;
    honey += (target - honey) * Math.min(1, step * 3);
    if (Math.abs(target - honey) < 0.001) honey = target;
    let warm = false;
    for (let index = 0; index < TRAIL; index += 1) {
      const left = Math.max(0, (trail[index * 3 + 2] ?? 0) - step * 1.5);
      trail[index * 3 + 2] = left;
      warm ||= left > 0;
    }
    for (let index = 0; index < RIPPLES; index += 1) {
      const age = ripples[index * 3 + 2] ?? -1;
      if (age < 0) continue;
      ripples[index * 3 + 2] = age > 2 ? -1 : age + step;
      warm = true;
    }

    gl.uniform1f(uniforms.time, time);
    gl.uniform3fv(uniforms.from, from);
    gl.uniform3fv(uniforms.to, to);
    gl.uniform1f(uniforms.wave, 1 - (1 - wave) ** 2);
    gl.uniform2f(uniforms.origin, ...origin);
    gl.uniform1f(uniforms.honey, honey);
    gl.uniform3fv(uniforms.trail, trail);
    gl.uniform3fv(uniforms.ripples, ripples);
    gl.drawArrays(gl.TRIANGLES, 0, 3);

    if (gap > SLOW_FRAME && gap < 1000) slow += 1;
    else slow = Math.max(0, slow - 0.5);
    if (slow > 12) {
      slow = 0;
      if (quality > 0.5) {
        quality = 0.5;
        // Resizing empties the canvas: fill it again before the browser shows this frame.
        resize();
        gl.drawArrays(gl.TRIANGLES, 0, 3);
      } else calm = true;
    }
    const busy = wave < 1 || warm || honey !== target;
    if (busy || !(calm || still.matches)) ask();
  };
  const ask = () => {
    if (frame === 0 && !document.hidden) frame = requestAnimationFrame(draw);
  };

  const onScene = () => {
    const scene = getScene();
    if (scene.palette !== palette) {
      palette = scene.palette;
      from = wave > 0.5 ? to : from;
      to = rgb(palette);
      wave = still.matches ? 1 : 0;
      if (performance.now() - pressedAt > 1500) origin = [window.innerWidth / 2, 0];
    }
    if (still.matches) honey = scene.honey;
    ask();
  };
  const onRipple = (x: number, y: number) => {
    if (still.matches) return;
    ripples.set([x, y, 0], (nextRipple % RIPPLES) * 3);
    nextRipple += 1;
    ask();
  };
  const onMove = ({ clientX: x, clientY: y, pointerType }: PointerEvent) => {
    if (still.matches || pointerType === "touch") return;
    const before = ((nextTrail + TRAIL - 1) % TRAIL) * 3;
    const moved = Math.hypot(x - (trail[before] ?? 0), y - (trail[before + 1] ?? 0));
    if (moved < 22 && (trail[before + 2] ?? 0) > 0) trail.set([x, y, 0.85], before);
    else {
      trail.set([x, y, 0.85], nextTrail * 3);
      nextTrail = (nextTrail + 1) % TRAIL;
    }
    ask();
  };
  const onDown = ({ clientX, clientY }: PointerEvent) => {
    pressedAt = performance.now();
    origin = [clientX, clientY];
    onRipple(clientX, clientY);
  };
  const onResize = () => {
    resize();
    ask();
  };
  const onLost = (event: Event) => {
    event.preventDefault();
    canvas.hidden = true;
  };

  resize();
  ask();
  const stops = [watchScene(onScene), watchRipples(onRipple)];
  const passive = { passive: true };
  window.addEventListener("resize", onResize);
  window.addEventListener("pointermove", onMove, passive);
  window.addEventListener("pointerdown", onDown, passive);
  document.addEventListener("visibilitychange", ask);
  still.addEventListener("change", ask);
  canvas.addEventListener("webglcontextlost", onLost);
  return () => {
    cancelAnimationFrame(frame);
    for (const stop of stops) stop();
    window.removeEventListener("resize", onResize);
    window.removeEventListener("pointermove", onMove);
    window.removeEventListener("pointerdown", onDown);
    document.removeEventListener("visibilitychange", ask);
    still.removeEventListener("change", ask);
    canvas.removeEventListener("webglcontextlost", onLost);
  };
}

/** The living comb behind the whole app. One canvas, kept from page to page. */
export function CombBackground() {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => (ref.current ? start(ref.current) : undefined), []);
  return <canvas ref={ref} className="comb-canvas" aria-hidden="true" />;
}
