import { useEffect, useRef, useState, type ReactNode } from "react";
import { ApiError } from "../api/client";
import {
  DIFFICULTIES,
  QUESTION_TYPES,
  type ReviewPassage,
  type ReviewQuestion,
} from "../api/reviews";
import { ProblemPanel } from "./ProblemPanel";
import { TYPE_MEANING, typeName } from "./review/advice";
import { keepDraft, readDraft } from "./review/draft";

/** Words under which the backend finds a passage too short. */
const SHORTEST = 15;

/** What is wrong, by field: `question`, `answer`, `passages`, `page 0`, `text 0`... */
type Errors = Readonly<Record<string, string>>;

/** The rules of the golden set, checked before anything is sent. */
function check({ question, answer, type, passages }: ReviewQuestion): Errors {
  const errors: Record<string, string> = {};
  if (question.trim() === "") errors.question = "Write the question.";
  if (answer.trim() === "")
    errors.answer =
      type === "unanswerable"
        ? "Say why the document can't answer it."
        : "Write the answer the passage gives.";
  if (type === "unanswerable" && passages.length > 0)
    errors.passages = "An unanswerable question has no passage. Remove them, or pick another type.";
  if (type === "multi_hop" && passages.length < 2)
    errors.passages = "A multi-hop question needs two passages or more.";
  if (type !== "unanswerable" && passages.length === 0)
    errors.passages = "Add the passage that answers the question.";
  passages.forEach(({ page, text }, index) => {
    if (page < 1) errors[`page ${String(index)}`] = "Write a page number, from 1.";
    if (text.trim() === "")
      errors[`text ${String(index)}`] = "Copy the words from the PDF, or remove this passage.";
  });
  return errors;
}

/** The field a refusal of the backend is about, or `null` when it doesn't say. */
function fieldOf(message: string): string | null {
  const passage = /^expected passages (\d+) (page|text)/.exec(message);
  if (passage) return `${passage[2] ?? ""} ${String(Number(passage[1]) - 1)}`;
  if (message.includes("passage")) return "passages";
  return /^(?:the )?(question|answer)\b/.exec(message)?.[1] ?? null;
}

interface FieldProps {
  label: string;
  name: string;
  error?: string | undefined;
  hint?: string;
  /** Gets what ties the control to its messages. */
  children: (ties: {
    "aria-invalid": boolean;
    "aria-describedby": string | undefined;
  }) => ReactNode;
}

function Field({ label, name, error, hint, children }: FieldProps) {
  const id = `field-${name.replace(" ", "-")}`;
  const described = [
    ...(error === undefined ? [] : [`${id}-error`]),
    ...(hint === undefined ? [] : [`${id}-hint`]),
  ];
  return (
    <div className="field">
      <label>
        {label}
        {children({
          "aria-invalid": error !== undefined,
          "aria-describedby": described.length > 0 ? described.join(" ") : undefined,
        })}
      </label>
      {error !== undefined && (
        <p className="field-error" id={`${id}-error`} role="alert">
          {error}
        </p>
      )}
      {hint !== undefined && (
        <p className="field-hint" id={`${id}-hint`}>
          {hint}
        </p>
      )}
    </div>
  );
}

function wordsHint(text: string): string {
  const words = text.trim() === "" ? 0 : text.trim().split(/\s+/).length;
  return words < SHORTEST
    ? `${String(words)} words. Aim for ${String(SHORTEST)} or more: unrelated text can match fewer by accident.`
    : `${String(words)} words. Long enough.`;
}

interface QuestionFormProps {
  documentId: string;
  question: ReviewQuestion;
  /** Id for the buttons outside the form that submit it. */
  id: string;
  /** Open on the passage rather than on the question. */
  onPassage: boolean;
  /** Told whether there is something to lose. */
  onDirty: (dirty: boolean) => void;
  /** Resolves to why the edit was refused, or `null`. */
  onSave: (edited: ReviewQuestion, accept: boolean) => Promise<{ error: unknown } | null>;
}

/**
 * Edits a question, its answer and its passages. Its buttons are in the page's action bar: the
 * one whose value is `accept` accepts the question too. What isn't saved is kept for later.
 */
export function QuestionForm(props: QuestionFormProps) {
  const { documentId, question, id, onPassage, onDirty, onSave } = props;
  const [kept] = useState(() => readDraft(documentId, question));
  const [edited, setEdited] = useState(kept ?? question);
  const [errors, setErrors] = useState<Errors>({});
  const [failure, setFailure] = useState<unknown>(null);
  const [saving, setSaving] = useState(false);
  const form = useRef<HTMLFormElement>(null);
  const passages = useRef<HTMLDivElement>(null);
  const dirty = JSON.stringify(edited) !== JSON.stringify(question);

  useEffect(() => {
    const start = onPassage ? passages.current : form.current;
    start?.querySelector("textarea")?.focus();
  }, [onPassage]);
  useEffect(() => {
    onDirty(dirty);
    keepDraft(documentId, question.id, dirty ? edited : null);
  }, [dirty, edited, documentId, question.id, onDirty]);
  // Take the person to the first field to correct.
  useEffect(() => {
    if (Object.keys(errors).length > 0)
      form.current
        ?.querySelector<HTMLElement>('[aria-invalid="true"], .form-passages > .field-error')
        ?.focus();
  }, [errors]);

  const change = (changes: Partial<ReviewQuestion>) => {
    setEdited({ ...edited, ...changes });
  };
  const changePassage = (index: number, changes: Partial<ReviewPassage>) => {
    change({
      passages: edited.passages.map((one, at) => (at === index ? { ...one, ...changes } : one)),
    });
  };
  const submit = async (accept: boolean) => {
    if (saving) return;
    const wrong = check(edited);
    setErrors(wrong);
    setFailure(null);
    if (Object.keys(wrong).length > 0) return;
    setSaving(true);
    const refused = await onSave(edited, accept);
    if (!refused) return;
    setSaving(false);
    const { error } = refused;
    const field = error instanceof ApiError && error.status === 422 ? fieldOf(error.message) : null;
    if (field !== null && error instanceof ApiError) setErrors({ [field]: error.message });
    else setFailure(error);
  };

  return (
    <form
      ref={form}
      id={id}
      className="review-form"
      noValidate
      aria-busy={saving}
      onSubmit={(event) => {
        event.preventDefault();
        const { submitter } = event.nativeEvent;
        void submit(submitter instanceof HTMLButtonElement && submitter.value === "accept");
      }}
    >
      <h1>Edit the question</h1>
      {kept && dirty && (
        <p className="form-kept">
          Your unsaved changes are back.{" "}
          <button
            type="button"
            className="text-button"
            onClick={() => {
              setEdited(question);
              setErrors({});
            }}
          >
            Start again from the saved question
          </button>
        </p>
      )}
      {failure !== null && <ProblemPanel error={failure} />}
      <Field name="question" label="Question" error={errors.question}>
        {(ties) => (
          <textarea
            {...ties}
            rows={2}
            value={edited.question}
            onChange={({ target }) => {
              change({ question: target.value });
            }}
          />
        )}
      </Field>
      <Field name="answer" label="Answer" error={errors.answer}>
        {(ties) => (
          <textarea
            {...ties}
            rows={2}
            value={edited.answer}
            onChange={({ target }) => {
              change({ answer: target.value });
            }}
          />
        )}
      </Field>
      <div className="review-form-row">
        <Field name="type" label="Type" hint={`${TYPE_MEANING[edited.type]}.`}>
          {(ties) => (
            <select
              {...ties}
              value={edited.type}
              onChange={({ target }) => {
                const type = QUESTION_TYPES.find((one) => one === target.value);
                if (type) change({ type });
              }}
            >
              {QUESTION_TYPES.map((type) => (
                <option key={type} value={type}>
                  {typeName(type)}
                </option>
              ))}
            </select>
          )}
        </Field>
        <Field name="difficulty" label="Difficulty">
          {(ties) => (
            <select
              {...ties}
              value={edited.difficulty}
              onChange={({ target }) => {
                const difficulty = DIFFICULTIES.find((one) => one === target.value);
                if (difficulty) change({ difficulty });
              }}
            >
              {DIFFICULTIES.map((difficulty) => (
                <option key={difficulty}>{difficulty}</option>
              ))}
            </select>
          )}
        </Field>
      </div>
      <div className="form-passages" ref={passages}>
        {errors.passages !== undefined && (
          <p className="field-error" role="alert" tabIndex={-1}>
            {errors.passages}
          </p>
        )}
        {edited.passages.map((passage, index) => (
          <fieldset key={index}>
            <legend>Passage {index + 1}</legend>
            <Field
              name={`text ${String(index)}`}
              label="Text, exactly as in the PDF"
              error={errors[`text ${String(index)}`]}
              hint={wordsHint(passage.text)}
            >
              {(ties) => (
                <textarea
                  {...ties}
                  rows={3}
                  value={passage.text}
                  onChange={({ target }) => {
                    changePassage(index, { text: target.value });
                  }}
                />
              )}
            </Field>
            <Field
              name={`page ${String(index)}`}
              label="Page of the PDF file"
              error={errors[`page ${String(index)}`]}
              hint="Counted from the first page of the file, not the number printed on it."
            >
              {(ties) => (
                <input
                  {...ties}
                  type="number"
                  inputMode="numeric"
                  min={1}
                  value={passage.page || ""}
                  onChange={({ target }) => {
                    changePassage(index, { page: Math.trunc(target.valueAsNumber) || 0 });
                  }}
                />
              )}
            </Field>
            <button
              type="button"
              className="text-button"
              onClick={() => {
                change({ passages: edited.passages.filter((_, at) => at !== index) });
              }}
            >
              Remove passage {index + 1}
            </button>
          </fieldset>
        ))}
        <button
          type="button"
          className="btn btn-line btn-small"
          onClick={() => {
            const page = edited.passages.at(-1)?.page ?? 1;
            change({ passages: [...edited.passages, { page, text: "" }] });
          }}
        >
          Add a passage
        </button>
      </div>
    </form>
  );
}
