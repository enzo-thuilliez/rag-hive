import { useEffect, useEffectEvent } from "react";

/** Whether a key press is text, a scroll or somebody else's, and not a shortcut. */
function isTaken(event: KeyboardEvent): boolean {
  const { target } = event;
  if (event.defaultPrevented || document.querySelector("dialog[open]")) return true;
  if (event.ctrlKey || event.metaKey || event.altKey) return true;
  if (event.shiftKey && event.key !== "?") return true;
  if (!(target instanceof Element)) return false;
  if (target.matches("input, textarea, select, [contenteditable]")) return true;
  // There the arrows scroll the page of the PDF.
  return event.key.startsWith("Arrow") && target.closest(".lens") !== null;
}

/**
 * Run an action when its key is pressed, unless the person is typing. Keys are in lower case.
 * With `form`, only Escape and Ctrl or Cmd with Enter count, and they work from its fields.
 */
export function useShortcuts(
  actions: Readonly<Record<string, (() => void) | undefined>>,
  form: { submit: () => void; leave: () => void } | null,
): void {
  const press = useEffectEvent((event: KeyboardEvent) => {
    let action: (() => void) | undefined;
    if (form) {
      if (event.defaultPrevented || document.querySelector("dialog[open]")) return;
      if (event.key === "Escape") action = form.leave;
      if (event.key === "Enter" && (event.ctrlKey || event.metaKey)) action = form.submit;
    } else if (!isTaken(event)) action = actions[event.key.toLowerCase()];
    if (!action) return;
    event.preventDefault();
    // A key held down must not decide about every question.
    if (!event.repeat || event.key.startsWith("Arrow")) action();
  });
  useEffect(() => {
    const listen = (event: KeyboardEvent) => {
      press(event);
    };
    window.addEventListener("keydown", listen);
    return () => {
      window.removeEventListener("keydown", listen);
    };
  }, []);
}
