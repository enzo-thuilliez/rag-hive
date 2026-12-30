/** Finds what was meant from a few letters. Pure and quick enough to run on each key press. */

/** How well a text matches, and which of its letters do. */
export interface Match {
  /** Higher is better. */
  score: number;
  /** Positions of the matching letters in the text. */
  hits: ReadonlySet<number>;
}

/** Lower case without accents, one character for one, so positions still hold. */
function plain(text: string): string {
  return Array.from({ length: text.length }, (_, index) => {
    const letter = text.charAt(index).normalize("NFD").charAt(0).toLowerCase();
    return letter === "" ? " " : letter;
  }).join("");
}

function startsWord(text: string, at: number): boolean {
  return at === 0 || !/[a-z0-9]/.test(text.charAt(at - 1));
}

interface Found {
  score: number;
  at: number[];
}

/** The letters of `word` one after the other in `text`, not too far apart, from `start` on. */
function scattered(word: string, text: string, start: number): number[] | null {
  const at: number[] = [];
  let from = start;
  for (const letter of word) {
    const next = text.indexOf(letter, from);
    if (next < 0) return null;
    at.push(next);
    from = next + 1;
  }
  const spread = (at.at(-1) ?? start) - start + 1;
  return spread <= word.length * 2 + 3 ? at : null;
}

function findWord(word: string, text: string): Found | null {
  const found: Found[] = [];
  const best = () => found.sort((a, b) => b.score - a.score)[0] ?? null;
  for (let start = text.indexOf(word); start >= 0; start = text.indexOf(word, start + 1)) {
    const at = Array.from(word, (_, index) => start + index);
    found.push({ score: (startsWord(text, start) ? 100 : 60) - Math.min(start, 20) / 2, at });
  }
  if (found.length > 0 || word.length < 2) return best();
  // Letters left out: only from the start of a word, or everything would match everything.
  for (let start = 0; start < text.length; start += 1) {
    if (text[start] !== word[0] || !startsWord(text, start)) continue;
    const at = scattered(word, text, start);
    if (!at) continue;
    const spread = (at.at(-1) ?? start) - start + 1;
    found.push({ score: 40 - (spread - word.length) * 2 - Math.min(start, 20) / 4, at });
  }
  return best();
}

/**
 * Match every word of `query` against `text`, or against `words`: other ways to say it, which are
 * not shown and count for less. Returns `null` when a word is found in neither.
 */
export function match(query: string, text: string, words = ""): Match | null {
  const hits = new Set<number>();
  const [target, others] = [plain(text), plain(words)];
  let score = 0;
  for (const word of plain(query).split(/\s+/).filter(Boolean)) {
    const found = findWord(word, target);
    if (found) {
      score += found.score;
      for (const at of found.at) hits.add(at);
      continue;
    }
    const at = others.indexOf(word);
    if (at < 0) return null;
    score += startsWord(others, at) ? 50 : 20;
  }
  return { score, hits };
}
