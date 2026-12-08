import { useSyncExternalStore } from "react";

/**
 * Whether a presentation is requested, shared by the Slides panel, the main
 * menu entry and the presenter overlay (one editor is mounted at a time).
 */
type PresenterRequest = { open: boolean; startFrameId: string | null };

let state: PresenterRequest = { open: false, startFrameId: null };
const listeners = new Set<() => void>();

const setState = (next: PresenterRequest) => {
  state = next;
  listeners.forEach((listener) => listener());
};

/** Starts presenting at `startFrameId`, or at the first visible slide. */
export const startPresentation = (startFrameId: string | null = null) =>
  setState({ open: true, startFrameId });

export const stopPresentation = () =>
  setState({ open: false, startFrameId: null });

const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
};

export const usePresenterRequest = () =>
  useSyncExternalStore(subscribe, () => state);
