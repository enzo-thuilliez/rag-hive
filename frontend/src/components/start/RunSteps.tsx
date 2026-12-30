import type { ReactNode } from "react";

/** A page that slides into its cell. */
const PAGE = (
  <g className="step-page">
    <path className="step-paper" d="M20 14h16l8 8v28H20Z" />
    <path className="step-ink" d="M25 27h14M25 34h14M25 41h9" />
  </g>
);

/** The agents, lit one after the other: one, one, three at once, one. */
const AGENTS = (
  <g className="step-agents">
    <path
      className="step-ink"
      d="M32 13v13M32 26 17 38M32 26v12M32 26l15 12M17 38l15 13M32 38v13M47 38 32 51"
    />
    <circle cx="32" cy="14" r="5" />
    <circle cx="32" cy="26" r="5" />
    <circle cx="17" cy="38" r="5" />
    <circle cx="32" cy="38" r="5" />
    <circle cx="47" cy="38" r="5" />
    <circle cx="32" cy="51" r="5" />
  </g>
);

/** A ranking that settles. */
const RANKING = (
  <g className="step-bars">
    <rect x="15" y="20" width="34" height="7" />
    <rect x="15" y="30" width="24" height="7" />
    <rect x="15" y="40" width="14" height="7" />
  </g>
);

const STEPS: readonly { title: string; text: string; art: ReactNode }[] = [
  { title: "Choose a PDF", text: "Yours, or one from the library.", art: PAGE },
  { title: "The agents run", text: "Watch each one work, live on the map.", art: AGENTS },
  {
    title: "Compare the pipelines",
    text: "One ranking, the same questions for all.",
    art: RANKING,
  },
];

/** The three steps of a run, and what each one gives. */
export function RunSteps() {
  return (
    <ol className="steps" aria-label="How a run goes">
      {STEPS.map(({ title, text, art }, index) => (
        <li key={title}>
          <svg viewBox="0 0 64 64" aria-hidden="true">
            <path className="step-cell" d="M32 0 60 16v32L32 64 4 48V16Z" />
            {art}
          </svg>
          <p>
            <b>
              <span className="step-number">{index + 1}</span> {title}
            </b>{" "}
            <span className="step-text">{text}</span>
          </p>
        </li>
      ))}
    </ol>
  );
}
