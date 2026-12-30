import { useRef, type PointerEvent, type ReactNode } from "react";
import type { ReviewQuestion } from "../../api/reviews";
import type { Gone, Side } from "./useReview";

/** Distance that decides, in pixels. */
const FAR = 96;
/** Speed that decides on a shorter distance, in pixels per millisecond. */
const FLICK = 0.55;
/** Movement before a touch is taken for a swipe or a scroll. */
const SLOP = 10;

interface Drag {
  id: number;
  x: number;
  y: number;
  at: number;
  /** Whether it is a swipe: a scroll never becomes one. */
  swiping: boolean;
}

interface DeckProps {
  current: ReviewQuestion;
  next: ReviewQuestion | undefined;
  gone: readonly Gone[];
  /** Side the current card comes back from, after an undo. */
  from: Side | null;
  canAccept: boolean;
  onSwipe: (side: Side) => void;
  children: (question: ReviewQuestion) => ReactNode;
}

/**
 * The pile of cards: the question on screen, the next one under it and the ones that are leaving.
 * A question keeps its element from one role to the next, so CSS moves it from where it is.
 */
export function Deck({ current, next, gone, from, canAccept, onSwipe, children }: DeckProps) {
  const drag = useRef<Drag | null>(null);
  const leaving = gone.filter(({ question }) => question.id !== current.id);
  const under = leaving.some(({ question }) => question.id === next?.id) ? undefined : next;
  const cards = [
    ...(under && under.id !== current.id ? [{ question: under, role: "card-next" }] : []),
    { question: current, role: from === null ? "card-current" : `card-current card-from-${from}` },
    ...leaving.map(({ question, side }) => ({ question, role: `card-gone card-gone-${side}` })),
  ];

  const pull = (card: HTMLElement, distance: number) => {
    card.style.transform =
      distance === 0
        ? ""
        : `translateX(${String(distance)}px) rotate(${String(distance * 0.03)}deg)`;
    card.style.setProperty("--accept", String(Math.min(1, Math.max(0, distance / FAR))));
    card.style.setProperty("--reject", String(Math.min(1, Math.max(0, -distance / FAR))));
  };

  const start = (event: PointerEvent<HTMLElement>) => {
    if (event.pointerType === "mouse" || !event.isPrimary) return;
    const { pointerId, clientX, clientY, timeStamp } = event;
    drag.current = { id: pointerId, x: clientX, y: clientY, at: timeStamp, swiping: false };
  };
  const move = (event: PointerEvent<HTMLElement>) => {
    const one = drag.current;
    if (one?.id !== event.pointerId) return;
    const distance = event.clientX - one.x;
    if (!one.swiping) {
      if (Math.abs(event.clientY - one.y) > SLOP) drag.current = null;
      if (Math.abs(distance) < SLOP || drag.current === null) return;
      one.swiping = true;
      event.currentTarget.setPointerCapture(event.pointerId);
      event.currentTarget.classList.add("card-held");
    }
    // It resists when there is nothing to accept yet.
    pull(event.currentTarget, distance > 0 && !canAccept ? distance * 0.2 : distance);
  };
  const end = (event: PointerEvent<HTMLElement>) => {
    const one = drag.current;
    drag.current = null;
    if (!one?.swiping) return;
    event.currentTarget.classList.remove("card-held");
    pull(event.currentTarget, 0);
    if (event.type === "pointercancel") return;
    const distance = event.clientX - one.x;
    const speed = Math.abs(distance) / Math.max(1, event.timeStamp - one.at);
    if (Math.abs(distance) < FAR && (speed < FLICK || Math.abs(distance) < FAR / 3)) return;
    if (distance > 0 && !canAccept) return;
    onSwipe(distance > 0 ? "right" : "left");
  };

  return (
    <div className="deck">
      {cards.map(({ question, role }) => {
        const active = question === current;
        return (
          <article
            key={question.id}
            className={`card ${role}`}
            inert={!active}
            aria-hidden={!active || undefined}
            onPointerDown={start}
            onPointerMove={move}
            onPointerUp={end}
            onPointerCancel={end}
          >
            {children(question)}
            <span className="stamp stamp-accept" aria-hidden="true">
              Accept
            </span>
            <span className="stamp stamp-reject" aria-hidden="true">
              Reject
            </span>
          </article>
        );
      })}
    </div>
  );
}
