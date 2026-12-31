import { CaptureUpdateAction } from "@excalidraw/excalidraw";
import type {
  ExcalidrawImperativeAPI,
  NormalizedZoomValue,
} from "@excalidraw/excalidraw/types";
import {
  DEFAULT_FOCUS_INSETS,
  fitBoundsInViewport,
  interpolateViewport,
  type ViewportTarget,
} from "./viewport";

const DURATION_MS = 300;
/** Slower, so an audience can follow where the canvas moves. */
export const PRESENTING_DURATION_MS = 600;
const easeInOut = (t: number) =>
  t < 0.5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2;

let cancelRunning: (() => void) | null = null;

export const focusEditor = (inside: HTMLElement) =>
  inside.closest<HTMLElement>(".excalidraw")?.focus();

/**
 * Zooms and scrolls so the frame fills the canvas area left of the Slides
 * panel (`panelWidth` px on the right), clear of the toolbars. Animated unless
 * the user prefers reduced motion. Viewport moves are not undoable.
 */
export const focusFrame = (
  api: ExcalidrawImperativeAPI,
  frame: { x: number; y: number; width: number; height: number },
  panelWidth: number,
  durationMs = DURATION_MS,
) => {
  cancelRunning?.();
  const appState = api.getAppState();
  // As when panning by hand; the followed user would pull the view back.
  if (appState.userToFollow) {
    api.updateScene({
      appState: { userToFollow: null },
      captureUpdate: CaptureUpdateAction.NEVER,
    });
  }
  const viewport = { width: appState.width, height: appState.height };
  const to = fitBoundsInViewport(frame, viewport, {
    ...DEFAULT_FOCUS_INSETS,
    right: DEFAULT_FOCUS_INSETS.right + Math.max(0, panelWidth),
  });
  const from: ViewportTarget = {
    zoom: appState.zoom.value,
    scrollX: appState.scrollX,
    scrollY: appState.scrollY,
  };
  const apply = (v: ViewportTarget) =>
    api.updateScene({
      appState: {
        zoom: { value: v.zoom as NormalizedZoomValue },
        scrollX: v.scrollX,
        scrollY: v.scrollY,
      },
      captureUpdate: CaptureUpdateAction.NEVER,
    });

  const reduceMotion =
    typeof window.matchMedia === "function" &&
    window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  if (reduceMotion) {
    apply(to);
    return;
  }

  let frameRequest = 0;
  const start = performance.now();
  const step = (now: number) => {
    const t = Math.min(1, (now - start) / durationMs);
    apply(t >= 1 ? to : interpolateViewport(from, to, viewport, easeInOut(t)));
    if (t < 1) frameRequest = requestAnimationFrame(step);
    else cancelRunning = null;
  };
  cancelRunning = () => cancelAnimationFrame(frameRequest);
  frameRequest = requestAnimationFrame(step);
};
