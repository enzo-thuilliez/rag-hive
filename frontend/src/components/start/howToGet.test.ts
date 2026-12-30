import { expect, it } from "vitest";
import { howToGet } from "./howToGet";

const EXTRA = "run `uv sync --extra embeddings`";

it("gives the command the backend names", () => {
  expect(howToGet(EXTRA, null).command).toBe("uv sync --extra embeddings");
});

it("follows a retriever's missing embedder to its own command", () => {
  const { text, command } = howToGet("no embedder can run", EXTRA);
  expect(text).toMatch(/embedder/);
  expect(command).toBe("uv sync --extra embeddings");
});

it("says where Ollama was looked for", () => {
  const { text, command } = howToGet("start Ollama at http://localhost:11434", null);
  expect(text).toContain("at http://localhost:11434.");
  expect(command).toBe("ollama serve");
});

it("repeats a reason it doesn't know", () => {
  expect(howToGet("needs `x`", null)).toEqual({ text: "Needs x.", command: null });
});
