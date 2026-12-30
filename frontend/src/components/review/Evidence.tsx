import { useCallback, useEffect, useRef, useState } from "react";
import { PAGE_IMAGE_SCALE, pageImageUrl, type BoundingBox } from "../../api/questions";
import type { ReviewQuestion } from "../../api/reviews";
import { useWidth } from "../../hooks/useWidth";
import { PdfPage } from "../PdfPage";
import { ProblemPanel } from "../ProblemPanel";
import type { Checked } from "./useChecks";

/** Most pixels per PDF point: past that, too little of the page is left around the passage. */
const CLOSEST = 1.7;

/** The rectangle around every box, or `null` without any. */
function around(boxes: readonly BoundingBox[]): BoundingBox | null {
  if (boxes.length === 0) return null;
  return {
    x0: Math.min(...boxes.map(({ x0 }) => x0)),
    y0: Math.min(...boxes.map(({ y0 }) => y0)),
    x1: Math.max(...boxes.map(({ x1 }) => x1)),
    y1: Math.max(...boxes.map(({ y1 }) => y1)),
  };
}

interface LensProps {
  documentId: string;
  page: number;
  boxes: BoundingBox[];
  /** Fill the frame with the passage rather than the page's width. */
  close: boolean;
}

/** A page in a frame, brought to its passage: nobody has to look for it. */
function Lens({ documentId, page, boxes, close }: LensProps) {
  const frame = useRef<HTMLDivElement>(null);
  const [measure, width] = useWidth();
  // Until its image is there, the frame still holds the page before.
  const [shown, setShown] = useState<string | null>(null);
  const wanted = pageImageUrl(documentId, page);

  const place = useCallback(() => {
    const box = frame.current;
    const image = box?.querySelector("img");
    const sheet = box?.firstElementChild;
    if (!box || !image?.naturalWidth || !(sheet instanceof HTMLElement)) return;
    const points = image.naturalWidth / PAGE_IMAGE_SCALE;
    const fitted = box.clientWidth / points;
    const target = around(boxes);
    const scale =
      close && target
        ? Math.max(
            fitted,
            Math.min(
              CLOSEST,
              (box.clientWidth * 0.92) / (target.x1 - target.x0),
              (box.clientHeight * 0.7) / (target.y1 - target.y0),
            ),
          )
        : fitted;
    sheet.style.width = `${String(points * scale)}px`;
    if (!target) {
      box.scrollTo(0, 0);
      return;
    }
    // A little above the middle, where reading starts.
    box.scrollTo(
      ((target.x0 + target.x1) / 2) * scale - box.clientWidth / 2,
      ((target.y0 + target.y1) / 2) * scale - box.clientHeight * 0.42,
    );
  }, [boxes, close]);

  // `width` too: a resized frame loses its place.
  useEffect(place, [place, page, width]);

  return (
    <div className={shown === wanted ? "lens" : "lens lens-wait"} ref={measure}>
      <div
        ref={frame}
        tabIndex={0}
        role="region"
        aria-label={`Page ${String(page)}`}
        onLoadCapture={() => {
          setShown(wanted);
          place();
        }}
        onErrorCapture={() => {
          setShown(wanted);
        }}
      >
        <div>
          <PdfPage documentId={documentId} page={page} passages={boxes} chunk={null} />
        </div>
      </div>
    </div>
  );
}

interface EvidenceProps {
  documentId: string;
  question: ReviewQuestion;
  checked: Checked;
  onRetry: () => void;
}

/** The page a question's passages are on, and the pages around it. */
export function Evidence({ documentId, question, checked, onRetry }: EvidenceProps) {
  const { passages } = question;
  const [close, setClose] = useState(true);
  // Belongs to one question: the next one opens on its own passage.
  const [turned, setTurned] = useState<{ id: string; page: number } | null>(null);
  const [last, setLast] = useState<number | null>(null);
  const page = turned?.id === question.id ? turned.page : (passages[0]?.page ?? 1);
  const [none] = useState<BoundingBox[]>([]);
  const [boxes, setBoxes] = useState(none);
  const found = passages.flatMap((one, at) =>
    one.page === page ? (checked.check?.boxes[at] ?? []) : [],
  );
  // The same boxes keep the same array, so that the page doesn't jump back to its passage.
  if (JSON.stringify(found) !== JSON.stringify(boxes)) setBoxes(found);

  const turn = (to: number) => {
    setTurned({ id: question.id, page: to });
  };
  const forward = () => {
    // How many pages the PDF has isn't known: the next one is tried first.
    const image = new Image();
    image.onload = () => {
      turn(page + 1);
    };
    image.onerror = () => {
      setLast(page);
    };
    image.src = pageImageUrl(documentId, page + 1);
  };

  if (checked.error !== null) return <ProblemPanel error={checked.error} onRetry={onRetry} />;
  return (
    <>
      {passages.length === 0 && (
        <p className="evidence-none">
          <strong>No passage, on purpose.</strong> The document should not answer this question.
          Leaf through the pages, or search the PDF for its main words, before you accept it.
        </p>
      )}
      <div className="evidence-bar">
        <div>
          <button
            type="button"
            className="turn"
            aria-label="Previous page"
            disabled={page <= 1}
            onClick={() => {
              turn(page - 1);
            }}
          >
            <svg viewBox="0 0 24 24" aria-hidden="true">
              <path d="m15 5-7 7 7 7" />
            </svg>
          </button>
          <b>Page {page}</b>
          <button
            type="button"
            className="turn"
            aria-label="Next page"
            disabled={page === last}
            onClick={forward}
          >
            <svg viewBox="0 0 24 24" aria-hidden="true">
              <path d="m9 5 7 7-7 7" />
            </svg>
          </button>
        </div>
        {(passages.length > 1 || passages.every((one) => one.page !== page)) &&
          passages.map((one, at) => (
            <button
              key={at}
              type="button"
              className="evidence-passage"
              aria-pressed={one.page === page}
              onClick={() => {
                turn(one.page);
              }}
            >
              Passage {passages.length > 1 && at + 1} on page {one.page}
            </button>
          ))}
        {passages.length > 0 && !checked.check && (
          <span className="evidence-wait">Finding the passage</span>
        )}
        {boxes.length > 0 && (
          <button
            type="button"
            className="evidence-passage evidence-zoom"
            aria-pressed={close}
            onClick={() => {
              setClose(!close);
            }}
          >
            Zoom on the passage
          </button>
        )}
      </div>
      <Lens documentId={documentId} page={page} boxes={boxes} close={close} />
    </>
  );
}
