import { Link } from "react-router";
import type { ResultQuestion } from "../api/results";
import type { RankedOutcome } from "../lib/ranking";

interface QuestionListProps {
  runId: string;
  questions: readonly ResultQuestion[];
  ranking: readonly RankedOutcome[];
}

/** Every question, hardest first, each leading to its passage and to who found it. */
export function QuestionList({ runId, questions, ranking }: QuestionListProps) {
  const running = ranking.filter(({ score }) => score !== null);
  const rows = questions
    .map((question, index) => ({
      ...question,
      full: running.filter(({ values }) => values[index] === 1).length,
    }))
    .sort((a, b) => a.full - b.full);
  if (running.length === 0) return null;
  return (
    <section className="question-list">
      <h2>Question by question</h2>
      <p>
        How many pipelines get a full score on each, hardest first. Open one to see its passage in
        the PDF and who found it.
      </p>
      <ul>
        {rows.map(({ id, text, full }) => (
          <li key={id}>
            <Link to={`/runs/${encodeURIComponent(runId)}/questions/${encodeURIComponent(id)}`}>
              <span>{text}</span>
              <b>
                {full} of {running.length}
              </b>
              <i style={{ width: `${String((100 * full) / running.length)}%` }} />
            </Link>
          </li>
        ))}
      </ul>
    </section>
  );
}
