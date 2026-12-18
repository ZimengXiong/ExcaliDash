import { useSyncExternalStore } from "react";
import { enterFullscreen, exitFullscreen } from "./fullscreen";

/**
 * Whether a presentation is requested, shared by the Slides panel, the main
 * menu entry and the presenter overlay (one editor is mounted at a time).
 * The presenter view is opened from the slideshow itself (toolbar or P).
 */
export type PresenterRequest = { open: boolean; startFrameId: string | null };

const CLOSED: PresenterRequest = { open: false, startFrameId: null };

let state: PresenterRequest = CLOSED;
const listeners = new Set<() => void>();

const setState = (next: PresenterRequest) => {
  state = next;
  listeners.forEach((listener) => listener());
};

/**
 * Starts presenting at `startFrameId`, or at the first visible slide, and
 * goes full screen. Call directly from a click or key handler: browsers only
 * allow full screen then.
 */
export const startPresentation = (startFrameId: string | null = null) => {
  enterFullscreen().catch(() => {});
  setState({ open: true, startFrameId });
};

export const stopPresentation = () => {
  exitFullscreen();
  setState(CLOSED);
};

const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
};

export const usePresenterRequest = () =>
  useSyncExternalStore(subscribe, () => state);
