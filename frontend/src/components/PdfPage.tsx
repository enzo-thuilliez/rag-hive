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

/** A page of the document with the expected passages highlighted and one chunk outlined. */
export function PdfPage({ documentId, page, passages, chunk }: PdfPageProps) {
  // The image's own size gives the page's, in points: the boxes' unit.
  const [size, setSize] = useState<{ url: string; box: string } | null>(null);
  const [failedUrl, setFailedUrl] = useState<string | null>(null);
  const url = pageImageUrl(documentId, page);
  return (
    <figure className="pdf-page">
      {failedUrl === url ? (
        <p>This page can&apos;t be shown: its PDF is no longer on the backend.</p>
      ) : (
        <div>
          <img
            src={url}
            alt={`Page ${String(page)} of ${documentId}`}
            onLoad={({ currentTarget: { naturalWidth, naturalHeight } }) => {
              const width = naturalWidth / PAGE_IMAGE_SCALE;
              const height = naturalHeight / PAGE_IMAGE_SCALE;
              setSize({ url, box: `0 0 ${String(width)} ${String(height)}` });
            }}
            onError={() => {
              setFailedUrl(url);
            }}
          />
          {size?.url === url && (
            <svg viewBox={size.box} aria-hidden="true">
              {passages.map((box) => (
                <Box
                  key={`${String(box.x0)}-${String(box.y0)}`}
                  box={box}
                  className="pdf-passage"
                />
              ))}
              {chunk && <Box box={chunk} className="pdf-chunk" />}
            </svg>
          )}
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
