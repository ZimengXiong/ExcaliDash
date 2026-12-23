/**
 * Multi-screen support through the Window Management API (Chromium). Lets the
 * audience view go full screen on the projector while the presenter view
 * stays on the laptop. Other browsers fall back to the current screen.
 */

import { hasSecondScreen } from "./secondScreen";

export type ScreenInfo = {
  availLeft: number;
  availTop: number;
  availWidth: number;
  availHeight: number;
  isInternal?: boolean;
  isPrimary?: boolean;
  label?: string;
};

type ScreenDetails = { screens: ScreenInfo[]; currentScreen: ScreenInfo };

export const supportsScreenPlacement = () =>
  typeof (window as Window & { getScreenDetails?: unknown })
    .getScreenDetails === "function";

/**
 * Screen for the slides: another screen than the presenter's, preferring an
 * external one (projector, TV) over a second built-in panel. Pure.
 */
export const pickAudienceScreen = <S extends ScreenInfo>(
  screens: readonly S[],
  current: S,
): S | null => {
  const others = screens.filter((screen) => screen !== current);
  return others.find((screen) => !screen.isInternal) ?? others[0] ?? null;
};

let cachedScreens: ScreenDetails | null = null;

/**
 * Screen details obtained earlier, or null. A click handler cannot wait for
 * getScreenDetails() without losing the click's permission to go full
 * screen, so details are fetched ahead of time (see primeScreenDetails).
 */
export const getCachedScreens = () => cachedScreens;

/** May show the browser's window-management permission prompt. */
export const getScreens = async (): Promise<ScreenDetails | null> => {
  if (!supportsScreenPlacement()) return null;
  try {
    cachedScreens = await (
      window as unknown as { getScreenDetails: () => Promise<ScreenDetails> }
    ).getScreenDetails();
    return cachedScreens;
  } catch {
    return null;
  }
};

/**
 * Fetches screen details without prompting: only when the window-management
 * permission is already granted. Safe to call often.
 */
export const primeScreenDetails = async () => {
  if (cachedScreens || !supportsScreenPlacement() || !hasSecondScreen()) {
    return;
  }
  try {
    const status = await navigator.permissions.query({
      name: "window-management" as PermissionName,
    });
    if (status.state !== "granted") return;
  } catch {
    return;
  }
  await getScreens();
};
