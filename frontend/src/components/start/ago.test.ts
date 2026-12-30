import { expect, it } from "vitest";
import { ago } from "./ago";

const MINUTE = 60_000;

it.each([
  [20_000, "just now"],
  [MINUTE, "1 minute ago"],
  [59 * MINUTE, "59 minutes ago"],
  [150 * MINUTE, "2 hours ago"],
  [25 * 60 * MINUTE, "yesterday"],
  [6 * 24 * 60 * MINUTE, "6 days ago"],
  [15 * 24 * 60 * MINUTE, "2 weeks ago"],
  [-5000, "just now"],
])("says how long ago %i ms is", (gap, text) => {
  expect(ago(1e12, 1e12 + gap)).toBe(text);
});
