import { useLayoutEffect, useRef, useState } from 'react';
import type { PageMargins } from '../types';

const A4_MM = { width: 210, height: 297 };
/** Compact on-canvas scale — physical accuracy matters for export (mm-based), not this preview. */
const MM_TO_PX = 2;

type PagedPreviewProps = {
  html: string;
  orientation: 'portrait' | 'landscape';
  margins: PageMargins;
  pageNumbering: boolean;
};

/**
 * Page-by-page paper preview: measures the resolved HTML once off-screen,
 * then "windows" that same continuous content through N clipped A4-shaped
 * boxes (one per page) so pages visibly separate without re-measuring text
 * flow per element.
 */
export function PagedPreview({ html, orientation, margins, pageNumbering }: PagedPreviewProps) {
  const measureRef = useRef<HTMLDivElement>(null);
  const [contentHeight, setContentHeight] = useState(0);

  const pageWidthPx = (orientation === 'portrait' ? A4_MM.width : A4_MM.height) * MM_TO_PX;
  const pageHeightPx = (orientation === 'portrait' ? A4_MM.height : A4_MM.width) * MM_TO_PX;
  const marginPx = {
    top: margins.top * MM_TO_PX,
    right: margins.right * MM_TO_PX,
    bottom: margins.bottom * MM_TO_PX,
    left: margins.left * MM_TO_PX,
  };
  const contentWidth = pageWidthPx - marginPx.left - marginPx.right;
  const contentAreaHeight = Math.max(1, pageHeightPx - marginPx.top - marginPx.bottom);

  useLayoutEffect(() => {
    if (measureRef.current) setContentHeight(measureRef.current.scrollHeight);
  }, [html, contentWidth]);

  const pageCount = Math.max(1, Math.ceil(contentHeight / contentAreaHeight));

  return (
    <div className="flex flex-col items-center gap-3" data-testid="paged-preview">
      <div
        ref={measureRef}
        className="doc-preview absolute -z-10 opacity-0"
        style={{ width: contentWidth, position: 'fixed', top: -99999, left: -99999 }}
        dangerouslySetInnerHTML={{ __html: html }}
      />
      {Array.from({ length: pageCount }, (_, i) => (
        <div
          key={i}
          className="relative shrink-0 overflow-hidden bg-white shadow-[0_2px_10px_rgba(0,0,0,0.25)]"
          style={{ width: pageWidthPx, height: pageHeightPx }}
        >
          <div
            className="absolute overflow-hidden"
            style={{
              top: marginPx.top,
              left: marginPx.left,
              width: contentWidth,
              height: contentAreaHeight,
            }}
          >
            <div
              className="doc-preview absolute w-full"
              style={{ top: -i * contentAreaHeight, width: contentWidth }}
              dangerouslySetInnerHTML={{ __html: html }}
            />
          </div>
          {pageNumbering && (
            <span className="absolute bottom-1 left-0 w-full text-center font-mono text-[8px] text-slate-400">
              {i + 1}
            </span>
          )}
        </div>
      ))}
    </div>
  );
}
