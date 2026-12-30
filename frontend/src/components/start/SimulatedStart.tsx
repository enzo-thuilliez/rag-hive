import type { ReactNode } from "react";
import { Link } from "react-router";
import { toast } from "../../toasts/store";
import { CopyCommand } from "../CopyCommand";
import { DropOverlay } from "./DropOverlay";
import { useFileDrop } from "./useFileDrop";

interface SimulatedStartProps {
  /** Address of the simulated run. */
  to: string;
  /** Such as `48 pipelines`. */
  count: string;
  children: ReactNode;
}

/** Takes the place of the start form without a backend: says what is made up, and what isn't. */
export function SimulatedStart({ to, count, children }: SimulatedStartProps) {
  const drag = useFileDrop(() => {
    toast({
      kind: "info",
      title: "No backend to read this PDF",
      text: "Start it with make dev, then drop the file again.",
    });
  });
  return (
    <div className="start">
      <DropOverlay drag={drag} />
      <div className="docs">
        <div className="docs-plate simulated">
          <h2>This is a simulation</h2>
          <p>
            The backend isn&apos;t running, so no PDF can be read. Switch frames on and off, then
            watch how a run goes. <b>Its scores are made up</b>: they say nothing about these
            components.
          </p>
          <p>To benchmark a real PDF, start the backend from the repository.</p>
          <CopyCommand command="make dev" />
        </div>
      </div>
      {children}
      <div className="dock">
        <div className="bar">
          <p>
            <b>Simulated run</b>
            <span>No PDF, no backend, made-up scores.</span>
          </p>
          <Link className="btn btn-honey" to={to}>
            Simulate {count}
          </Link>
        </div>
      </div>
    </div>
  );
}
