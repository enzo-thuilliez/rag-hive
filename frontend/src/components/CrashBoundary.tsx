import { Component, type ReactNode } from "react";
import { Outlet, useLocation } from "react-router";
import { ProblemPanel } from "./ProblemPanel";

interface CrashBoundaryProps {
  children: ReactNode;
}

/** Shows what went wrong instead of an empty window when a page breaks. */
export class CrashBoundary extends Component<CrashBoundaryProps, { error: unknown }> {
  override state: { error: unknown } = { error: null };

  /** React calls this with whatever was thrown while drawing. */
  static getDerivedStateFromError(error: unknown): { error: unknown } {
    return { error };
  }

  /** The page, or its failure. */
  override render(): ReactNode {
    if (this.state.error === null) return this.props.children;
    return (
      <section className="results-empty">
        <ProblemPanel
          level={1}
          error={this.state.error}
          onRetry={() => {
            window.location.reload();
          }}
        >
          <a href="/">Back to the start</a>
        </ProblemPanel>
      </section>
    );
  }
}

/** Keeps a broken page from taking the navigation with it. Another page starts afresh. */
export function PageBoundary() {
  const { pathname } = useLocation();
  return (
    <CrashBoundary key={pathname}>
      <Outlet />
    </CrashBoundary>
  );
}
