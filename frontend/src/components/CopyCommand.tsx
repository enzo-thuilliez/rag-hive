import { useState } from "react";
import { toast } from "../toasts/store";

/** A command to run, with a button that copies it. */
export function CopyCommand({ command }: { command: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <div className="command">
      <code>{command}</code>
      <button
        type="button"
        aria-label={`Copy ${command}`}
        onClick={() => {
          navigator.clipboard.writeText(command).then(
            () => {
              setCopied(true);
              window.setTimeout(() => {
                setCopied(false);
              }, 2000);
            },
            () => {
              toast({
                kind: "info",
                title: "Couldn't copy",
                text: "The browser refused. Select the command and copy it by hand.",
              });
            },
          );
        }}
      >
        {copied ? "Copied" : "Copy"}
      </button>
    </div>
  );
}
