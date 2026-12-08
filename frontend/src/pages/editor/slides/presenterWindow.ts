import { presenterViewUrl } from "./presenterChannel";

/**
 * Opens the presenter-view page in its own window (a normal pop-up, or the
 * "companion" window right after full screen on another screen). Must run in
 * a click or key handler, or pop-up blockers refuse it. Returns null when
 * blocked.
 */
export const openPresenterViewWindow = (
  session: string,
  screen?: { availLeft: number; availTop: number } | null,
): Window | null => {
  const left = (screen?.availLeft ?? 0) + 40;
  const top = (screen?.availTop ?? 0) + 40;
  try {
    return window.open(
      presenterViewUrl(session),
      `excalidash-presenter-view-${session}`,
      `popup=yes,width=1200,height=760,left=${left},top=${top}`,
    );
  } catch {
    return null;
  }
};
