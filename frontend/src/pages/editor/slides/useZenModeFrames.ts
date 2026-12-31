import { useEffect } from "react";
import type { ExcalidrawImperativeAPI } from "@excalidraw/excalidraw/types";

/**
 * Hides frame outlines and names while zen mode is on, so the canvas can be
 * presented over a screen share. Frames still clip their content. Local to
 * this editor: Excalidraw's frameRendering is neither saved nor synced.
 */
export const useZenModeFrames = (api: ExcalidrawImperativeAPI | null) => {
  useEffect(() => {
    if (!api) return;
    // Compares with the actual state instead of tracking zen mode toggles:
    // loading or resetting a scene can change either one.
    const sync = () => {
      const { zenModeEnabled, frameRendering } = api.getAppState();
      const visible = !zenModeEnabled;
      if (
        frameRendering.name !== visible ||
        frameRendering.outline !== visible
      ) {
        api.updateFrameRendering({ name: visible, outline: visible });
      }
    };
    sync();
    return api.onChange(sync);
  }, [api]);
};
