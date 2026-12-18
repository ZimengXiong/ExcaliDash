import type { ScreenInfo } from "./screens";

/**
 * Full screen for presenting. The whole page goes full screen (the presenter
 * overlay covers it), so it can be requested synchronously in the click that
 * starts the show, before the overlay exists: browsers only allow it during a
 * click or key press.
 */
export const enterFullscreen = (screen?: ScreenInfo | null): Promise<void> => {
  const element =
    typeof document === "undefined" ? null : document.documentElement;
  if (!element?.requestFullscreen) {
    return Promise.reject(new Error("Fullscreen API unavailable"));
  }
  return element.requestFullscreen(
    screen ? ({ screen } as FullscreenOptions) : undefined,
  );
};

export const isFullscreen = () =>
  typeof document !== "undefined" && !!document.fullscreenElement;

export const exitFullscreen = () => {
  if (isFullscreen()) document.exitFullscreen().catch(() => {});
};
