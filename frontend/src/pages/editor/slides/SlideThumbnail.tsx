import React, { useEffect, useState } from "react";
import { elementsOverlappingBBox, exportToSvg } from "@excalidraw/excalidraw";
import type { NonDeletedExcalidrawElement } from "@excalidraw/excalidraw/element/types";
import type { ExcalidrawImperativeAPI } from "@excalidraw/excalidraw/types";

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

/**
 * Small preview of one frame, rendered with exportToSvg({ exportingFrame }) so
 * it matches what the presenter will show. Debounced so dragging elements in
 * the frame does not re-render on every pointer move.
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
      const elements = api.getSceneElements();
      const frame = elements.find(
        (element) => element.id === frameId && element.type === "frame",
      );
      if (!frame || frame.type !== "frame") return;
      const appState = api.getAppState();
      try {
        const svg = await exportToSvg({
          // Same element set as Excalidraw's own "export frame": children
          // plus unattached elements overlapping the frame.
          elements: [
            frame,
            ...elementsOverlappingBBox({
              elements,
              bounds: frame,
              type: "overlap",
            }).filter(
              (element: NonDeletedExcalidrawElement) =>
                element.id !== frameId &&
                (!element.frameId || element.frameId === frameId),
            ),
          ],
          appState: {
            exportBackground: true,
            viewBackgroundColor: appState.viewBackgroundColor,
            exportWithDarkMode: appState.theme === "dark",
          },
          files: api.getFiles(),
          exportingFrame: frame,
          exportPadding: 0,
          skipInliningFonts: true,
        });
        if (cancelled) return;
        setFailed(false);
        setSrc(
          `data:image/svg+xml;charset=utf-8,${encodeURIComponent(
            new XMLSerializer().serializeToString(svg),
          )}`,
        );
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
