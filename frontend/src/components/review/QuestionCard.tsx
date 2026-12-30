import type { Decision, ReviewCheck, ReviewQuestion } from "../../api/reviews";
import { adviceFor, compareNumbers, TYPE_MEANING, typeName, type Piece } from "./advice";

const BADGE: Record<Decision, string | null> = {
  undecided: null,
  accepted: "Accepted",
  rejected: "Rejected",
};

/** Text with its numbers marked: full when the other text has them, dashed when it doesn't. */
function Pieces({ pieces, missing }: { pieces: Piece[]; missing: boolean }) {
  return pieces.map(({ text, shared }, index) =>
    shared === null || (!shared && !missing) ? (
      text
    ) : (
      <mark key={index} className={shared ? undefined : "not-found"}>
        {text}
      </mark>
    ),
  );
}

interface QuestionCardProps {
  question: ReviewQuestion;
  number: number;
  total: number;
  check: ReviewCheck | null;
  onFix: () => void;
}

/** What a card says: the question, its answer, the passage and what the checks found. */
export function QuestionCard({ question, number, total, check, onFix }: QuestionCardProps) {
  const { type, difficulty, decision, answer, passages } = question;
  const texts = passages.map(({ text }) => text.replace(/\s+/g, " "));
  const pieces = compareNumbers(answer, texts.join(" "));
  // An answer that says why there is none has no passage to be compared with.
  const compared = passages.length > 0;
  const absent = compared ? pieces.filter(({ shared }) => shared === false) : [];
  const badge = BADGE[decision];
  return (
    <>
      <p className="card-kind">
        <span>
          Question {number} of {total}
        </span>
        <span title={`${typeName(type)}: ${TYPE_MEANING[type]}`}>{typeName(type)}</span>
        <span>{difficulty}</span>
        {badge !== null && <b className={`badge badge-${decision}`}>{badge}</b>}
      </p>
      <h1>{question.question}</h1>
      <p className="card-answer">{compared ? <Pieces pieces={pieces} missing /> : answer}</p>
      {passages.map(({ page }, index) => (
        <blockquote key={index}>
          <Pieces pieces={compareNumbers(texts[index] ?? "", answer)} missing={false} />
          <cite>Page {page}</cite>
        </blockquote>
      ))}
      {absent.length > 0 && (
        <p className="card-absent">
          Not written in the passage: {[...new Set(absent.map(({ text }) => text))].join(", ")}.
          Check by hand.
        </p>
      )}
      {check !== null && check.problems.length > 0 && (
        <div className="card-problems">
          <h2>Check this first</h2>
          <ul>
            {check.problems.map((problem, index) => {
              const { title, text } = adviceFor(problem);
              return (
                <li key={index}>
                  <strong>{title}</strong>
                  <span>{text}</span>
                </li>
              );
            })}
          </ul>
          <button type="button" className="btn btn-line btn-small" onClick={onFix}>
            Fix the passage
          </button>
        </div>
      )}
    </>
  );
}
