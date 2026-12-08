import React, { useEffect, useState } from "react";
import type { ExcalidrawImperativeAPI } from "@excalidraw/excalidraw/types";
import { renderSlidePng } from "./renderSlide";

type SlideThumbnailProps = {
  api: ExcalidrawImperativeAPI;
  frameId: string;
  /** Re-render when this changes (frame/children versions, theme, background). */
  renderKey: string;
  label: string;
  /** Shown over the last good preview when re-rendering fails. */
  failedLabel: string;
};

const THUMBNAIL_DEBOUNCE_MS = 400;
/** Longest side of a thumbnail in pixels: sharp across the panel widths. */
const THUMBNAIL_MAX_SIZE = 960;

/**
 * Small preview of one frame, rendered from the same element set as the
 * presenter. Drawn as a PNG on a canvas in this page, so the editor's loaded
 * fonts apply (an SVG in an <img> cannot use them and falls back to a default
 * font). Debounced so dragging elements in the frame does not re-render on
 * every pointer move.
 */
export const SlideThumbnail: React.FC<SlideThumbnailProps> = ({
  api,
  frameId,
  renderKey,
  label,
  failedLabel,
}) => {
  const [src, setSrc] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let cancelled = false;
    const timer = window.setTimeout(async () => {
      try {
        const png = await renderSlidePng(api, frameId, THUMBNAIL_MAX_SIZE);
        if (!png || cancelled) return;
        setFailed(false);
        setSrc(png);
      } catch (error) {
        console.warn("[slides] thumbnail render failed", frameId, error);
        if (!cancelled) setFailed(true);
      }
    }, THUMBNAIL_DEBOUNCE_MS);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [api, frameId, renderKey]);

  return (
    <div className="relative flex aspect-video w-full items-center justify-center overflow-hidden rounded border border-gray-200 bg-gray-50 dark:border-neutral-700 dark:bg-neutral-800">
      {src ? (
        <img
          src={src}
          alt={label}
          className="max-h-full max-w-full object-contain"
          draggable={false}
        />
      ) : null}
      {failed ? (
        <span className="absolute bottom-1 left-1 rounded bg-red-600/90 px-1.5 py-0.5 text-[10px] font-semibold text-white">
          {failedLabel}
        </span>
      ) : null}
    </div>
  );
};
