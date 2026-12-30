import type { CSSProperties } from "react";
import { Link } from "react-router";
import type { ResultQuestion } from "../api/results";
import { useSeen } from "../hooks/useSeen";
import type { RankedOutcome } from "../lib/ranking";

interface QuestionListProps {
  questionPath: (id: string) => string;
  questions: readonly ResultQuestion[];
  ranking: readonly RankedOutcome[];
}

/** Every question, hardest first, each leading to its passage and to who found it. */
export function QuestionList({ questionPath, questions, ranking }: QuestionListProps) {
  const [ref, seen] = useSeen();
  const running = ranking.filter(({ score }) => score !== null);
  if (running.length === 0) return null;
  const rows = questions
    .map((question, index) => ({
      ...question,
      full: running.filter(({ values }) => values[index] === 1).length,
    }))
    .sort((a, b) => a.full - b.full);
  const groups = [
    { title: "Nobody gets these in full", rows: rows.filter(({ full }) => full === 0) },
    {
      title: "These tell the pipelines apart",
      rows: rows.filter(({ full }) => full > 0 && full < running.length),
    },
    { title: "Everyone gets these", rows: rows.filter(({ full }) => full === running.length) },
  ].filter((group) => group.rows.length > 0);

  return (
    <section ref={ref} className={seen ? "question-list question-list-seen" : "question-list"}>
      <h2>Question by question</h2>
      <p>
        How many pipelines get a full score on each. Open one to see its passage in the PDF and who
        found it.
      </p>
      {groups.map(({ title, rows: group }) => (
        <div key={title} className="question-group">
          <h3>{title}</h3>
          <ul>
            {group.map(({ id, text, full }) => (
              <li key={id}>
                <Link to={questionPath(id)}>
                  <i style={{ "--share": full / running.length } as CSSProperties} />
                  <span>{text}</span>
                  <b>
                    {full} of {running.length}
                  </b>
                </Link>
              </li>
            ))}
          </ul>
        </div>
      ))}
    </section>
  );
}
