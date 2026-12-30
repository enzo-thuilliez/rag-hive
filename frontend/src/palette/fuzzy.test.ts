import { expect, it } from "vitest";
import { match } from "./fuzzy";

const lit = (query: string, text: string) =>
  [...(match(query, text)?.hits ?? [])].map((at) => text.charAt(at)).join("");

it("finds words in any order, whatever the case and the accents", () => {
  expect(lit("BULLETIN ecb", "ECB Economic Bulletin")).toBe("BulletinECB");
  expect(lit("reference", "Document de référence")).toBe("référence");
});

it("finds a word with letters left out, from the start of a word only", () => {
  expect(lit("blt", "ECB Economic Bulletin")).toBe("Blt");
  expect(match("lltn", "ECB Economic Bulletin")).toBeNull();
});

it("wants every word, in the text or in its other words", () => {
  expect(match("ecb failed", "ECB Bulletin")).toBeNull();
  expect(match("ecb failed", "ECB Bulletin", "failed run")).not.toBeNull();
});

it("prefers the start of a word", () => {
  const score = (text: string) => match("map", text)?.score ?? 0;
  expect(score("Live map")).toBeGreaterThan(score("Roadmap"));
});
