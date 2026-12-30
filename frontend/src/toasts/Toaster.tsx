import { useEffect, useState, useSyncExternalStore } from "react";
import { Link } from "react-router";
import { dismiss, getToasts, watchToasts, type Toast, type ToastKind } from "./store";

const MARK: Record<ToastKind, string> = {
  done: "m7 12.5 3.4 3.4L17 9",
  info: "M12 11v6M12 7.4v.2",
  busy: "",
  failed: "m8.5 8.5 7 7m0-7-7 7",
};

function ToastPlate({ toast }: { toast: Toast }) {
  const { id, kind, title, text, action, life } = toast;
  const [held, setHeld] = useState(false);

  // Starts over after a hover, so there is always time to finish reading.
  useEffect(() => {
    if (life === null || held) return;
    const timer = window.setTimeout(() => {
      dismiss(id);
    }, life);
    return () => {
      window.clearTimeout(timer);
    };
  }, [id, life, held, toast]);

  const close = () => {
    dismiss(id);
  };
  return (
    <li
      className={`toast toast-${kind}`}
      onPointerEnter={() => {
        setHeld(true);
      }}
      onPointerLeave={() => {
        setHeld(false);
      }}
      onFocus={() => {
        setHeld(true);
      }}
      onBlur={() => {
        setHeld(false);
      }}
    >
      <span className="toast-mark" aria-hidden="true">
        <svg viewBox="0 0 24 24">
          <path d={MARK[kind]} />
        </svg>
      </span>
      <div className="toast-text">
        <strong>{title}</strong>
        {text !== undefined && <p>{text}</p>}
        {action &&
          ("to" in action ? (
            <Link to={action.to} onClick={close}>
              {action.label}
            </Link>
          ) : (
            <button
              type="button"
              onClick={() => {
                action.run();
                close();
              }}
            >
              {action.label}
            </button>
          ))}
      </div>
      <button
        type="button"
        className="toast-close"
        aria-label={`Dismiss: ${title}`}
        onClick={close}
      >
        <svg viewBox="0 0 24 24" aria-hidden="true">
          <path d="m7 7 10 10M17 7 7 17" />
        </svg>
      </button>
      {life !== null && (
        <i
          key={`${title}${String(held)}`}
          className="toast-life"
          style={{
            animationDuration: `${String(life)}ms`,
            animationPlayState: held ? "paused" : "running",
          }}
        />
      )}
    </li>
  );
}

/** Shows the toasts, and has screen readers announce them. */
export function Toaster() {
  const toasts = useSyncExternalStore(watchToasts, getToasts);
  return (
    <section className="toaster" aria-label="Notifications">
      <ol aria-live="polite" aria-relevant="additions text">
        {toasts.map((toast) => (
          <ToastPlate key={toast.id} toast={toast} />
        ))}
      </ol>
    </section>
  );
}
