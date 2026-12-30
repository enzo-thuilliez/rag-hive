import { useCallback, useEffect, useRef, useState } from "react";
import { pageImageUrl } from "../../api/questions";
import { checkQuestion, type ReviewCheck, type ReviewQuestion } from "../../api/reviews";

/** What is known of a question's passages. Both are `null` until the check answers. */
export interface Checked {
  check: ReviewCheck | null;
  error: unknown;
}

const UNKNOWN: Checked = { check: null, error: null };

/** An edited passage needs a new check. */
function keyOf({ id, passages }: ReviewQuestion): string {
  return `${id} ${JSON.stringify(passages)}`;
}

/**
 * The checks of the questions on screen and next, and the images of their pages. They are asked
 * for ahead, so that a question is complete when it comes up.
 */
export function useChecks(documentId: string, wanted: readonly ReviewQuestion[]) {
  const [found, setFound] = useState<ReadonlyMap<string, Checked>>(() => new Map());
  const asked = useRef(new Set<string>());

  const ask = useCallback(
    (question: ReviewQuestion) => {
      const key = keyOf(question);
      if (asked.current.has(key)) return;
      asked.current.add(key);
      const store = (checked: Checked) => {
        setFound((before) => new Map(before).set(key, checked));
      };
      checkQuestion(documentId, question.id).then(
        (check) => {
          store({ check, error: null });
        },
        (error: unknown) => {
          // Asked again the next time the question comes up.
          asked.current.delete(key);
          store({ check: null, error });
        },
      );
      const [first] = question.passages;
      if (first) new Image().src = pageImageUrl(documentId, first.page);
    },
    [documentId],
  );

  // The questions themselves are new objects after each save.
  const keys = wanted.map(keyOf).join("\n");
  useEffect(() => {
    wanted.forEach(ask);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- `keys` stands for `wanted`
  }, [keys, ask]);

  return {
    checkOf: (question: ReviewQuestion): Checked => found.get(keyOf(question)) ?? UNKNOWN,
    askAgain: (question: ReviewQuestion) => {
      setFound((before) => {
        const after = new Map(before);
        after.delete(keyOf(question));
        return after;
      });
      ask(question);
    },
  };
}
