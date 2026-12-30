import { useEffect, useRef, useState } from "react";
import type { Decision, ReviewQuestion, ReviewQuestions } from "../../api/reviews";
import { explain } from "../../lib/problem";
import { dismiss, toast } from "../../toasts/store";
import { getSitting, setSitting, type Timed } from "./pace";
import { forgetAhead, saveInOrder } from "./queue";

/** Side of the screen a card leaves by. */
export type Side = "left" | "right";

/** A card on its way out. */
export interface Gone {
  question: ReviewQuestion;
  side: Side;
}

/** A decision the backend didn't take, as the person made it. */
export interface Unsaved {
  question: ReviewQuestion;
  error: unknown;
}

/** A change that can be undone. */
interface Step {
  before: ReviewQuestion;
  after: ReviewQuestion;
}

/** Longest a card takes to leave, in milliseconds. Matches `.card` in review.css. */
const LEAVING = 420;

/** The first undecided question after this position, going round. Undefined when all are decided. */
export function nextUndecided(
  questions: readonly ReviewQuestion[],
  from: number,
): ReviewQuestion | undefined {
  return [...questions.slice(from + 1), ...questions.slice(0, from + 1)].find(
    ({ decision }) => decision === "undecided",
  );
}

function sideOf(decision: Decision): Side {
  return decision === "rejected" ? "left" : "right";
}

/**
 * The review of one document. Decisions show at once and are saved behind, in order. One that
 * can't be saved is taken back on screen, and kept so that it can be sent again.
 */
export function useReview({ documentId, questions: loaded }: ReviewQuestions) {
  const [questions, setQuestions] = useState<readonly ReviewQuestion[]>(loaded);
  const [currentId, setCurrentId] = useState(() => nextUndecided(loaded, -1)?.id);
  const [steps, setSteps] = useState<readonly Step[]>([]);
  const [gone, setGone] = useState<readonly Gone[]>([]);
  const [back, setBack] = useState<{ id: string; side: Side } | null>(null);
  const [unsaved, setUnsaved] = useState<readonly Unsaved[]>([]);
  const [saving, setSaving] = useState(0);
  const [sitting, setTimes] = useState<readonly Timed[]>(getSitting);
  const [said, setSaid] = useState("");
  const [finishedNow, setFinishedNow] = useState(false);

  /** Each question as the backend has it. */
  const confirmed = useRef(new Map(loaded.map((one) => [one.id, one])));
  /** The last thing sent about each question, until the backend answers. */
  const sent = useRef(new Map<string, ReviewQuestion>());
  // Also read by the toast, which outlives the page.
  const failed = useRef<readonly Unsaved[]>([]);
  const shownAt = useRef(0);

  const position = questions.findIndex(({ id }) => id === currentId);
  const toastId = `review-${documentId}`;

  useEffect(() => {
    shownAt.current = Date.now();
  }, [currentId]);

  useEffect(() => {
    if (gone.length === 0) return;
    const timer = window.setTimeout(() => {
      setGone([]);
    }, LEAVING);
    return () => {
      window.clearTimeout(timer);
    };
  }, [gone]);

  // Closing the tab now would lose something.
  const atRisk = saving > 0 || unsaved.length > 0;
  useEffect(() => {
    if (!atRisk) return;
    const warn = (event: BeforeUnloadEvent) => {
      event.preventDefault();
    };
    window.addEventListener("beforeunload", warn);
    return () => {
      window.removeEventListener("beforeunload", warn);
    };
  }, [atRisk]);

  const replace = (question: ReviewQuestion) => {
    setQuestions((all) => all.map((one) => (one.id === question.id ? question : one)));
  };

  /** Save a question. Resolves to why it failed, or `null`, also when a later save replaces it. */
  const send = async (question: ReviewQuestion): Promise<{ error: unknown } | null> => {
    const { id } = question;
    const isLast = () => sent.current.get(id) === question;
    forgetAhead(documentId);
    sent.current.set(id, question);
    setSaving((count) => count + 1);
    let failure: { error: unknown } | null = null;
    try {
      const saved = await saveInOrder(documentId, question);
      confirmed.current.set(id, saved);
      if (isLast()) replace(saved);
    } catch (error) {
      const known = confirmed.current.get(id);
      if (isLast() && known) {
        replace(known);
        failure = { error };
      }
    }
    if (isLast()) sent.current.delete(id);
    setSaving((count) => count - 1);
    return failure;
  };

  const time = (next: readonly Timed[]) => {
    setSitting(next);
    setTimes(next);
  };

  const setFailures = (next: readonly Unsaved[]) => {
    failed.current = next;
    setUnsaved(next);
    const last = next.at(-1);
    if (!last) {
      dismiss(toastId);
      return;
    }
    const one = next.length === 1;
    toast(
      {
        kind: "failed",
        title: one ? "A decision wasn't saved" : `${String(next.length)} decisions weren't saved`,
        text: explain(last.error).cause,
        action: { label: "Send again", run: retry },
      },
      toastId,
    );
  };

  /** Show a change now and save it behind. */
  const apply = (question: ReviewQuestion) => {
    replace(question);
    void send(question).then((failure) => {
      if (!failure) return;
      // It never happened, so there is nothing to undo and no time to count.
      setSteps((all) => all.filter(({ after }) => after !== question));
      time(getSitting().filter(({ id }) => id !== question.id));
      const others = failed.current.filter((one) => one.question.id !== question.id);
      setFailures([...others, { question, error: failure.error }]);
    });
  };

  function retry() {
    const again = failed.current;
    setFailures([]);
    for (const { question } of again) apply(question);
  }

  /** Forget a failure once the person has decided again about its question. */
  const settle = (id: string) => {
    const others = failed.current.filter(({ question }) => question.id !== id);
    if (others.length < failed.current.length) setFailures(others);
  };

  const show = (id: string | undefined) => {
    setCurrentId(id);
    setBack(null);
  };

  /** Everything a decision changes on screen. */
  const decided = (before: ReviewQuestion, after: ReviewQuestion) => {
    settle(after.id);
    setSteps((all) => [...all, { before, after }]);
    const others = getSitting().filter(({ id }) => id !== after.id);
    if (after.decision === "undecided") {
      time(others);
      setSaid("Back to review.");
      return;
    }
    time([...others, { id: after.id, seconds: (Date.now() - shownAt.current) / 1000 }]);
    setGone((all) => [
      ...all.filter(({ question }) => question.id !== after.id),
      { question: after, side: sideOf(after.decision) },
    ]);
    setSaid(after.decision === "accepted" ? "Accepted." : "Rejected.");
    const updated = questions.map((one) => (one.id === after.id ? after : one));
    const next = nextUndecided(updated, position);
    setFinishedNow(next === undefined);
    show(next?.id);
  };

  return {
    questions,
    /** Position of the question on screen, -1 when there is none. */
    position,
    gone,
    /** The question an undo has just brought back, and from where. */
    back,
    unsaved,
    sitting,
    saving: saving > 0,
    /** What has just happened, in a word or two. */
    said,
    /** Whether the last decision, made just now, was the last one to make. */
    finishedNow,
    canUndo: steps.length > 0,
    show: (id: string | undefined) => {
      setSaid("");
      show(id);
    },
    /** Decide about the question on screen. The decision it already has is taken back. */
    decide: (decision: Decision) => {
      const question = questions[position];
      if (!question) return;
      const after: ReviewQuestion = {
        ...question,
        decision: question.decision === decision ? "undecided" : decision,
      };
      decided(question, after);
      apply(after);
    },
    /**
     * Save an edit, with a new decision if it has one. Waits for the backend, which checks the
     * question: resolves to why it was refused, or `null`.
     */
    edit: async (edited: ReviewQuestion): Promise<{ error: unknown } | null> => {
      const before = questions.find(({ id }) => id === edited.id);
      const failure = await send(edited);
      if (failure || !before) return failure;
      if (edited.decision !== before.decision) decided(before, edited);
      else {
        settle(edited.id);
        setSteps((all) => [...all, { before, after: edited }]);
        setSaid("Changes saved.");
      }
      return null;
    },
    undo: () => {
      const step = steps.at(-1);
      if (!step) return;
      const { before, after } = step;
      setSteps(steps.slice(0, -1));
      settle(before.id);
      time(getSitting().filter(({ id }) => id !== before.id));
      setGone((all) => all.filter(({ question }) => question.id !== before.id));
      setCurrentId(before.id);
      setBack(before.id === currentId ? null : { id: before.id, side: sideOf(after.decision) });
      setSaid("Undone.");
      apply(before);
    },
    retry,
    /** Leave the unsaved decisions as the backend has them. */
    dropUnsaved: () => {
      setFailures([]);
    },
  };
}

/** What `useReview` gives. */
export type ReviewSession = ReturnType<typeof useReview>;
