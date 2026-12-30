import { useState } from "react";

/** One choice: its value, its label and, when it needs one, a sentence that explains it. */
export type Choice = readonly [value: string, label: string, hint?: string | undefined];

interface ChoicesProps {
  legend: string;
  className?: string;
  choices: readonly Choice[];
  chosen: string;
  onChoose: (value: string) => void;
}

/** A row of buttons, one of them pressed. Pointing at one shows what it means before choosing. */
export function Choices({ legend, className = "", choices, chosen, onChoose }: ChoicesProps) {
  const [looked, setLooked] = useState<string | null>(null);
  const hint = choices.find(([value]) => value === (looked ?? chosen))?.[2];
  const forget = () => {
    setLooked(null);
  };
  return (
    <fieldset className={`choices ${className}`}>
      <legend>{legend}</legend>
      <div>
        {choices.map(([value, label]) => (
          <button
            key={value}
            type="button"
            aria-pressed={value === chosen}
            onClick={() => {
              onChoose(value);
            }}
            onPointerEnter={({ pointerType }) => {
              if (pointerType === "mouse") setLooked(value);
            }}
            onPointerLeave={forget}
            onFocus={() => {
              setLooked(value);
            }}
            onBlur={forget}
          >
            {label}
          </button>
        ))}
      </div>
      {hint !== undefined && <p>{hint}</p>}
    </fieldset>
  );
}
