import { Bee } from "./Bee";

/**
 * The hive's waiting sign: a bee doing the waggle dance, the figure of eight by which bees tell
 * each other where to go. `label` says what is being waited for.
 */
export function Waggle({ label, large = false }: { label: string; large?: boolean }) {
  return (
    <div className={large ? "waggle waggle-large" : "waggle"} role="status">
      <div className="waggle-floor" aria-hidden="true">
        <svg viewBox="0 0 200 120">
          <path d="M100 96V24C100 4 184 0 184 60S100 116 100 96V24C100 4 16 0 16 60s84 56 84 36Z" />
        </svg>
        <span className="waggle-bee">
          <Bee />
        </span>
      </div>
      <p className={large ? "sr-only" : undefined}>{label}</p>
    </div>
  );
}
