/** Turns the backend's reason for a missing component into something to do. */

/** What to do to get a component. */
export interface Remedy {
  text: string;
  command: string | null;
}

/**
 * Explain `reason`, as `GET /api/components` words it. `embedder` is why the embedder can't run,
 * since the retrievers that need one only say that none can.
 */
export function howToGet(reason: string, embedder: string | null): Remedy {
  if (reason === "no embedder can run" && embedder !== null && embedder !== reason) {
    const { text, command } = howToGet(embedder, null);
    return { text: `It searches with an embedder, and that one can't run yet. ${text}`, command };
  }
  const command = /^run `([^`]+)`$/.exec(reason)?.[1];
  if (command !== undefined) return { text: "Run this in the backend folder.", command };
  if (reason.startsWith("start Ollama"))
    return {
      text: `Ollama isn't answering${reason.slice("start Ollama".length)}. Open it, or run this.`,
      command: "ollama serve",
    };
  const plain = reason.replaceAll("`", "");
  return { text: `${plain.charAt(0).toUpperCase()}${plain.slice(1)}.`, command: null };
}
