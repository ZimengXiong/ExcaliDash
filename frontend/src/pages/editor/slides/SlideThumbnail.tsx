import React, { useEffect, useState } from "react";
import clsx from "clsx";
import type { ExcalidrawImperativeAPI } from "@excalidraw/excalidraw/types";
import { renderSlidePng } from "./renderSlide";

type SlideThumbnailProps = {
  api: ExcalidrawImperativeAPI;
  frameId: string;
  /** Re-render when this changes (frame/children versions, theme, background). */
  renderKey: string;
  /** Shown over the last good preview when re-rendering fails. */
  failedLabel: string;
  dimmed: boolean;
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
  failedLabel,
  dimmed,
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
    <div className="relative flex aspect-video w-full items-center justify-center overflow-hidden rounded-t-[10px] bg-slate-200 dark:bg-neutral-950">
      {src ? (
        <img
          src={src}
          alt=""
          className={clsx(
            "max-h-full max-w-full object-contain outline outline-1 -outline-offset-1 outline-slate-900/10 dark:outline-white/15",
            dimmed && "opacity-40",
          )}
          draggable={false}
        />
      ) : null}
      {failed ? (
        <span className="absolute bottom-2 left-2 rounded-lg bg-rose-600 px-2 py-1 text-[11px] font-semibold text-white">
          {failedLabel}
        </span>
      ) : null}
    </div>
  );
};
