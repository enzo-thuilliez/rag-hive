/** The comb's shaders. Every pixel finds its cell, so the cost doesn't grow with their number. */

/** Pointer positions kept as a fading trail. */
export const TRAIL = 10;
/** Ripples that can cross the comb at once. */
export const RIPPLES = 4;

/** One triangle that covers the window. */
export const VERTEX = `#version 300 es
void main() {
  vec2 p = vec2((gl_VertexID << 1) & 2, gl_VertexID & 2);
  gl_Position = vec4(p * 2.0 - 1.0, 0.0, 1.0);
}`;

/**
 * Colours are arrays of five: cell, second cell tone, joint, warmth under the pointer, honey.
 * Lengths are in CSS pixels, from the top left.
 */
export const FRAGMENT = `#version 300 es
precision highp float;
uniform vec2 uSize;
uniform float uScale;
uniform float uTime;
uniform float uCell;
uniform vec3 uFrom[5];
uniform vec3 uTo[5];
uniform float uWave;
uniform vec2 uOrigin;
uniform float uHoney;
uniform vec3 uTrail[${String(TRAIL)}];
uniform vec3 uRipples[${String(RIPPLES)}];
out vec4 color;

const vec2 GRID = vec2(1.0, 1.7320508);

float hash(vec2 p) {
  p = fract(p * vec2(123.34, 456.21));
  p += dot(p, p + 45.32);
  return fract(p.x * p.y);
}

void main() {
  vec2 px = vec2(gl_FragCoord.x, uSize.y * uScale - gl_FragCoord.y) / uScale;
  vec2 p = px / uCell;
  vec2 a = mod(p, GRID) - GRID * 0.5;
  vec2 b = mod(p - GRID * 0.5, GRID) - GRID * 0.5;
  vec2 cell = dot(a, a) < dot(b, b) ? a : b;
  vec2 middle = (p - cell) * uCell;
  vec2 id = floor((p - cell) * 2.0 + 0.5);
  float dice = hash(id * 0.137 + 1.7);

  // Each cell turns over as the front of the wave reaches it.
  float reach = length(uSize) + 260.0;
  float turn = clamp((uWave * (reach + 260.0) - distance(middle, uOrigin)) / 260.0 - dice * 0.25, 0.0, 1.0);
  bool turned = turn > 0.5;
  float open = abs(cos(turn * 3.14159265));

  float heat = 0.0;
  for (int i = 0; i < ${String(TRAIL)}; i++) {
    float d = distance(middle, uTrail[i].xy) / (uCell * 1.55);
    heat = max(heat, uTrail[i].z * exp(-d * d));
  }
  for (int i = 0; i < ${String(RIPPLES)}; i++) {
    float age = uRipples[i].z;
    if (age < 0.0) continue;
    float d = (distance(middle, uRipples[i].xy) - age * 620.0) / (uCell * 1.3);
    heat = max(heat, exp(-d * d) * exp(-age * 2.4));
  }

  // A slow swell keeps the comb breathing, and a few cells glow on their own.
  float swell = 0.5 + 0.5 * sin(middle.x * 0.0042 + middle.y * 0.006 - uTime * 0.55 + dice * 1.6);
  float spark = smoothstep(0.985, 1.0, sin(uTime * (0.25 + dice * 0.35) + dice * 80.0)) * step(0.6, dice);
  heat = clamp(heat + spark * 0.55, 0.0, 1.0);

  float height = 1.0 - middle.y / uSize.y;
  float slosh = sin(middle.x * 0.009 + uTime * 1.1) * 0.022 + (dice - 0.5) * 0.07;
  float surface = uHoney * 1.16 - 0.06 + slosh * step(0.001, uHoney);
  float filled = smoothstep(-0.02, 0.02, surface - height);
  float lip = filled * smoothstep(0.13, 0.0, surface - height);

  float edge = max(abs(cell.x), dot(abs(cell), vec2(0.5, 0.8660254)));
  float size = 0.478 * open;
  float soft = 1.0 / (uCell * uScale);
  float inside = 1.0 - smoothstep(size - soft, size + soft, edge);
  // Light from the top left on a shallow bevel.
  float bevel = smoothstep(size - 0.075, size, edge) * dot(normalize(cell + 1e-4), vec2(-0.55, -0.83));

  vec3 base = turned ? uTo[0] : uFrom[0];
  vec3 tone = turned ? uTo[1] : uFrom[1];
  vec3 joint = mix(uFrom[2], uTo[2], turn);
  vec3 warm = turned ? uTo[3] : uFrom[3];
  vec3 honey = turned ? uTo[4] : uFrom[4];
  vec3 wax = mix(base, tone, swell * 0.75 + dice * 0.25);
  wax = mix(wax, honey, filled * 0.9);
  wax = mix(wax, warm, clamp(heat + lip * 0.55, 0.0, 1.0));
  wax += bevel * 0.05;
  color = vec4(mix(joint, wax, inside), 1.0);
}`;
