import { useState } from "react";
import {
  DIFFICULTIES,
  QUESTION_TYPES,
  type ReviewPassage,
  type ReviewQuestion,
} from "../api/reviews";

interface QuestionFormProps {
  question: ReviewQuestion;
  /** Id for the buttons outside the form that submit it. */
  id: string;
  onSave: (edited: ReviewQuestion) => void;
}

/** Edits a question, its answer and its passages. Its buttons are in the page's action bar. */
export function QuestionForm({ question, id, onSave }: QuestionFormProps) {
  const [edited, setEdited] = useState(question);
  const change = (changes: Partial<ReviewQuestion>) => {
    setEdited({ ...edited, ...changes });
  };
  const changePassage = (index: number, changes: Partial<ReviewPassage>) => {
    change({
      passages: edited.passages.map((one, at) => (at === index ? { ...one, ...changes } : one)),
    });
  };

  return (
    <form
      id={id}
      className="review-form"
      onSubmit={(event) => {
        event.preventDefault();
        onSave(edited);
      }}
    >
      <label>
        Question
        <textarea
          autoFocus
          required
          rows={3}
          value={edited.question}
          onChange={({ target }) => {
            change({ question: target.value });
          }}
        />
      </label>
      <label>
        Answer
        <textarea
          required
          rows={3}
          value={edited.answer}
          onChange={({ target }) => {
            change({ answer: target.value });
          }}
        />
      </label>
      <div className="review-form-row">
        <label>
          Type
          <select
            value={edited.type}
            onChange={({ target }) => {
              const type = QUESTION_TYPES.find((one) => one === target.value);
              if (type) change({ type });
            }}
          >
            {QUESTION_TYPES.map((type) => (
              <option key={type} value={type}>
                {type.replace("_", "-")}
              </option>
            ))}
          </select>
        </label>
        <label>
          Difficulty
          <select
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
        </label>
      </div>
      {edited.passages.map((passage, index) => (
        <fieldset key={index}>
          <legend>Passage {index + 1}</legend>
          <label>
            Page of the PDF file
            <input
              type="number"
              required
              min={1}
              value={passage.page || ""}
              onChange={({ target }) => {
                changePassage(index, { page: Math.trunc(target.valueAsNumber) || 0 });
              }}
            />
          </label>
          <label>
            Text, exactly as in the PDF
            <textarea
              required
              rows={5}
              value={passage.text}
              onChange={({ target }) => {
                changePassage(index, { text: target.value });
              }}
            />
          </label>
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
        className="text-button"
        onClick={() => {
          const page = edited.passages.at(-1)?.page ?? 1;
          change({ passages: [...edited.passages, { page, text: "" }] });
        }}
      >
        Add a passage
      </button>
    </form>
  );
}
