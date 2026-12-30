/** What to look at in a question, and what the automatic checks mean. */
import type { QuestionType, ReviewQuestion } from "../../api/reviews";

/** What each type of question is, in a few words. */
export const TYPE_MEANING: Record<QuestionType, string> = {
  factual: "one fact, stated in the text",
  table: "read in a table",
  definition: "what a term means",
  multi_hop: "needs several passages",
  procedural: "how something is done",
  unanswerable: "the document does not answer it",
};

/** The type as shown to people. */
export function typeName(type: QuestionType): string {
  return type.replace("_", "-");
}

/** Something to explain, with its name. */
export interface Advice {
  title: string;
  text: string;
}

/** What must be true of a question to accept it. Same rules as `data/golden/drafts/README.md`. */
export function whatToCheck({
  type,
  difficulty,
}: Pick<ReviewQuestion, "type" | "difficulty">): Advice[] {
  return [
    {
      title: "It stands alone",
      text: "You understand the question without seeing the page, and it has a single answer.",
    },
    type === "unanswerable"
      ? {
          title: "The document doesn't answer it",
          text: "No page gives the answer. Search the PDF for the main words to be sure.",
        }
      : {
          title: "The answer is right",
          text: "The passage is enough to give it, all of it, and it is on the page shown.",
        },
    {
      title: "The labels fit",
      text: `It really is ${typeName(type)} (${TYPE_MEANING[type]}), and ${difficulty}.`,
    },
  ];
}

/** Explain a problem of `ReviewCheck.problems`. One nobody knows is shown as it came. */
export function adviceFor(problem: string): Advice {
  const missing = /^the passage is not in the text of page (\d+)$/.exec(problem);
  if (missing)
    return {
      title: `These words aren't on page ${missing[1] ?? ""}`,
      text: "Pipelines would be scored on a passage they can't find there. Correct the page number, or copy the words again from the PDF.",
    };
  const elsewhere = /^the passage is also on page (.+)$/.exec(problem);
  if (elsewhere)
    return {
      title: `The same words are also on page ${elsewhere[1] ?? ""}`,
      text: "Finding the other page may not count. Make the passage longer, so that only one page has it.",
    };
  const short = /^the passage has (\d+) words: under (\d+)/.exec(problem);
  if (short)
    return {
      title: `The passage is short: ${short[1] ?? ""} words`,
      text: `Unrelated text can match so few words by accident. Add the words around it, up to ${short[2] ?? ""} or more.`,
    };
  return { title: problem, text: "Edit the question to fix it, or reject it." };
}

const NUMBER = /\d+(?:[.,]\d+)*/g;

/** The numbers written in a text, without thousands separators. */
function numbersIn(text: string): Set<string> {
  return new Set(Array.from(text.matchAll(NUMBER), ([number]) => number.replaceAll(",", "")));
}

/** A piece of text, and whether it is a number that both texts have. */
export interface Piece {
  text: string;
  /** `null` for anything but a number. */
  shared: boolean | null;
}

/** Cut `text` around its numbers, and say which ones are written in `other` too. */
export function compareNumbers(text: string, other: string): Piece[] {
  const known = numbersIn(other);
  const pieces: Piece[] = [];
  let end = 0;
  for (const { 0: number, index } of text.matchAll(NUMBER)) {
    if (index > end) pieces.push({ text: text.slice(end, index), shared: null });
    pieces.push({ text: number, shared: known.has(number.replaceAll(",", "")) });
    end = index + number.length;
  }
  if (end < text.length) pieces.push({ text: text.slice(end), shared: null });
  return pieces;
}
