import { useEffect } from "react";
import type { ExcalidrawImperativeAPI } from "@excalidraw/excalidraw/types";
import { focusFrame, PRESENTING_DURATION_MS } from "./focusFrame";
import { getAdjacentSlideId, getSlides } from "./slideModel";

const KEY_STEPS: Record<string, 1 | -1> = { ArrowRight: 1, ArrowLeft: -1 };

const ALT_KEY = /Mac|iPod|iPhone|iPad/.test(navigator.platform)
  ? "Option"
  : "Alt";
/** The shortcuts as shown to the user, named as on their keyboard. */
export const SLIDE_SHORTCUT_KEYS = `${ALT_KEY}+← / ${ALT_KEY}+→`;

/**
 * Alt+arrow in Excalidraw goes from a single selected shape to the shapes it
 * is connected to by elbow arrows; other arrows are not followed.
 */
const isFollowingArrows = (api: ExcalidrawImperativeAPI) => {
  const selected = api.getAppState().selectedElementIds;
  const elements = api.getSceneElements();
  const nodes = elements.filter((element) => selected[element.id]);
  if (nodes.length !== 1) return false;
  const [{ id }] = nodes;
  return elements.some(
    (element) =>
      element.type === "arrow" &&
      "elbowed" in element &&
      element.elbowed &&
      !!element.startBinding &&
      !!element.endBinding &&
      (element.startBinding.elementId === id ||
        element.endBinding.elementId === id),
  );
};

/**
 * Focus in a text field or a dialog. Buttons do not count: they keep focus
 * after a click, and Excalidraw's are radios and checkboxes.
 */
const isTypingOrInDialog = (target: EventTarget | null) =>
  target instanceof HTMLElement &&
  (target.isContentEditable ||
    !!target.closest(
      "input:not([type='radio'], [type='checkbox']), textarea, select, [role='dialog']",
    ));

/**
 * Alt+Right / Alt+Left move the canvas to the next / previous slide. Plain and
 * Shift+arrow keys are Excalidraw's, for moving the selected elements.
 */
export const useSlideShortcuts = (
  api: ExcalidrawImperativeAPI | null,
  currentId: string | null,
  setCurrentId: (frameId: string) => void,
  getPanelWidth: () => number,
) => {
  useEffect(() => {
    if (!api) return;
    const onKeyDown = (event: KeyboardEvent) => {
      const step = KEY_STEPS[event.key];
      if (!step || !event.altKey) return;
      if (event.ctrlKey || event.metaKey || event.shiftKey) return;
      if (isTypingOrInDialog(event.target)) return;
      if (api.getAppState().openDialog) return;
      if (isFollowingArrows(api)) return;
      const elements = api.getSceneElements();
      const frameId = getAdjacentSlideId(getSlides(elements), currentId, step);
      const frame = elements.find((element) => element.id === frameId);
      if (!frame) return;
      // Alt+Left is also "back" in browsers on Windows and Linux.
      event.preventDefault();
      event.stopPropagation();
      if (event.repeat) return;
      setCurrentId(frame.id);
      focusFrame(api, frame, getPanelWidth(), PRESENTING_DURATION_MS);
    };
    // Capture: ahead of Excalidraw. On the document, so that the presenter
    // overlay, which captures keys on the window, keeps them to itself.
    document.addEventListener("keydown", onKeyDown, true);
    return () => document.removeEventListener("keydown", onKeyDown, true);
  }, [api, currentId, setCurrentId, getPanelWidth]);
};
