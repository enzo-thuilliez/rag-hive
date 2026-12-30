import { useState } from "react";
import { PAGE_IMAGE_SCALE, pageImageUrl, type BoundingBox } from "../api/questions";

interface PdfPageProps {
  documentId: string;
  page: number;
  /** Lines of the expected passages on this page. */
  passages: readonly BoundingBox[];
  /** The retrieved chunk to outline, if it is on this page. */
  chunk: BoundingBox | null;
}

function Box({ box, className }: { box: BoundingBox; className: string }) {
  return (
    <rect
      className={className}
      x={box.x0}
      y={box.y0}
      width={box.x1 - box.x0}
      height={box.y1 - box.y0}
    />
  );
}

/** A page image that has loaded, and its size in points: the boxes' unit. */
interface Sheet {
  url: string;
  page: number;
  size: string;
}

/**
 * A page of the document with the expected passages highlighted and one chunk outlined.
 *
 * The page on screen stays until the next one has loaded, then they slide past each other, the
 * way pages turn: a later page comes from the right, an earlier one from the left.
 */
export function PdfPage({ documentId, page, passages, chunk }: PdfPageProps) {
  const [sheet, setSheet] = useState<Sheet | null>(null);
  const [leaving, setLeaving] = useState<Sheet | null>(null);
  const [failedUrl, setFailedUrl] = useState<string | null>(null);
  const url = pageImageUrl(documentId, page);
  const loaded = sheet?.url === url;
  const old = loaded ? leaving : sheet;
  const turn = !loaded ? "waiting" : !old ? "first" : old.page < page ? "next" : "previous";
  return (
    <figure className="pdf-page">
      {failedUrl === url ? (
        <p>This page can&apos;t be shown: its PDF is no longer on the backend.</p>
      ) : (
        <div className={`pdf-turn pdf-${turn}`}>
          {old && <img key={old.url} className="pdf-old" src={old.url} alt="" />}
          <div key={url} className="pdf-sheet">
            <img
              src={url}
              alt={`Page ${String(page)} of ${documentId}`}
              onLoad={({ currentTarget: { naturalWidth, naturalHeight } }) => {
                const width = naturalWidth / PAGE_IMAGE_SCALE;
                const height = naturalHeight / PAGE_IMAGE_SCALE;
                setLeaving(sheet?.url === url ? null : sheet);
                setSheet({ url, page, size: `0 0 ${String(width)} ${String(height)}` });
              }}
              onError={() => {
                setFailedUrl(url);
              }}
            />
            {loaded && (
              <svg viewBox={sheet.size} aria-hidden="true">
                {passages.map((box) => (
                  <Box
                    key={`${String(box.x0)}-${String(box.y0)}`}
                    box={box}
                    className="pdf-passage"
                  />
                ))}
                {chunk && (
                  <Box
                    key={`${String(chunk.x0)}-${String(chunk.y0)}-${String(chunk.y1)}`}
                    box={chunk}
                    className="pdf-chunk"
                  />
                )}
              </svg>
            )}
          </div>
        </div>
      )}
      <figcaption>
        Page {page}
        {passages.length > 0 && (
          <>
            <i className="pdf-key-passage" /> expected passage
          </>
        )}
        {chunk && (
          <>
            <i className="pdf-key-chunk" /> retrieved chunk
          </>
        )}
      </figcaption>
    </figure>
  );
}
