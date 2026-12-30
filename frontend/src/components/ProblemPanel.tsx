import type { ReactNode } from "react";
import { explain } from "../lib/problem";
import { CopyCommand } from "./CopyCommand";

interface ProblemPanelProps {
  /** Whatever was thrown. */
  error: unknown;
  /** Tries again. Shown only when that can help. */
  onRetry?: () => void;
  /** Heading level: 1 when the failure is the whole page. */
  level?: 1 | 2;
  /** Other ways out, such as a link. */
  children?: ReactNode;
}

/** A failure with its cause, the next thing to do, and the original message underneath. */
export function ProblemPanel({ error, onRetry, level = 2, children }: ProblemPanelProps) {
  const { title, cause, next, command, retry, detail } = explain(error);
  const canRetry = retry && onRetry !== undefined;
  const Heading = level === 1 ? "h1" : "h2";
  return (
    <div className="problem" role="alert">
      <span className="problem-mark" aria-hidden="true" />
      <div className="problem-text">
        <Heading>{title}</Heading>
        <p>{cause}</p>
        <p>{next}</p>
        {command !== null && <CopyCommand command={command} />}
        {(canRetry || children !== undefined) && (
          <div className="problem-ways">
            {canRetry && (
              <button type="button" className="btn" onClick={onRetry}>
                Try again
              </button>
            )}
            {children}
          </div>
        )}
        <details>
          <summary>Details</summary>
          <code>{detail}</code>
        </details>
      </div>
    </div>
  );
}
