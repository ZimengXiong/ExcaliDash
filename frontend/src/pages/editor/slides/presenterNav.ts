/**
 * Presenter navigation: key mapping and index moves. Pure, unit-tested.
 *
 * Indexes run over visible slides; `total` (one past the last slide) is the
 * black "end of presentation" screen, as in PowerPoint.
 */

export type PresenterCommand =
  | "next"
  | "prev"
  | "first"
  | "last"
  | "black"
  | "exit"
  | "fullscreen"
  | "notes"
  | "presenterView";

const KEY_COMMANDS: Record<string, PresenterCommand> = {
  ArrowRight: "next",
  ArrowDown: "next",
  PageDown: "next",
  " ": "next",
  Enter: "next",
  n: "next",
  N: "next",
  ArrowLeft: "prev",
  ArrowUp: "prev",
  PageUp: "prev",
  Backspace: "prev",
  Home: "first",
  End: "last",
  b: "black",
  B: "black",
  ".": "black",
  Escape: "exit",
  f: "fullscreen",
  F: "fullscreen",
  s: "notes",
  S: "notes",
  p: "presenterView",
  P: "presenterView",
};

/**
 * Command for a key press, or null. Presses with Ctrl/Meta/Alt are left to
 * the browser (zoom, tab switching, ...). Clickers send PageUp/PageDown.
 */
export const keyToCommand = (event: {
  key: string;
  ctrlKey?: boolean;
  metaKey?: boolean;
  altKey?: boolean;
  target?: EventTarget | null;
}): PresenterCommand | null => {
  if (event.ctrlKey || event.metaKey || event.altKey) return null;
  if (
    (event.key === "Enter" || event.key === " ") &&
    (event.target as Element | null | undefined)?.closest?.(
      "button, a, input, textarea",
    )
  )
    return null;
  return KEY_COMMANDS[event.key] ?? null;
};

export const keepFocusOnButtonPress = (event: {
  target: EventTarget;
  preventDefault: () => void;
}): void => {
  if ((event.target as Element).closest("button")) event.preventDefault();
};

export const navigate = (
  index: number,
  total: number,
  command: "next" | "prev" | "first" | "last",
): number => {
  if (total <= 0) return 0;
  switch (command) {
    case "next":
      return Math.min(index + 1, total);
    case "prev":
      return Math.max(Math.min(index, total) - 1, 0);
    case "first":
      return 0;
    case "last":
      return total - 1;
  }
};

/**
 * Index (among visible slides) to start from. Starting on a hidden slide
 * starts at the next visible one; unknown or absent ids start at 0.
 */
export const getStartIndex = (
  allSlides: readonly { frameId: string; hidden: boolean }[],
  startFrameId: string | null,
): number => {
  if (!startFrameId) return 0;
  const position = allSlides.findIndex((s) => s.frameId === startFrameId);
  if (position < 0) return 0;
  const visibleBefore = allSlides
    .slice(0, position)
    .filter((slide) => !slide.hidden).length;
  const visibleTotal = allSlides.filter((slide) => !slide.hidden).length;
  return visibleBefore < visibleTotal ? visibleBefore : 0;
};
