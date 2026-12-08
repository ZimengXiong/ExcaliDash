/**
 * Second-screen detection without any permission prompt: `screen.isExtended`
 * (Window Management API, Chromium). Firefox and Safari do not have it.
 */

export type ScreenSetup = "extended" | "single" | "unknown";

/**
 * "extended": more than one screen; "single": one screen; "unknown": the
 * browser does not tell (isExtended undefined). Pure apart from the default
 * argument, so tests can pass any screen-like object.
 */
export const detectScreenSetup = (
  screenLike: unknown = typeof window === "undefined"
    ? undefined
    : window.screen,
): ScreenSetup => {
  const value = (screenLike as { isExtended?: unknown } | null | undefined)
    ?.isExtended;
  if (value === true) return "extended";
  if (value === false) return "single";
  return "unknown";
};

/** True only when a second screen is known to be attached. */
export const hasSecondScreen = (...screenLike: [unknown?]) =>
  detectScreenSetup(...screenLike) === "extended";
