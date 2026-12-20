import { useEffect } from "react";

const isTextEditor = (target: EventTarget | null): target is HTMLElement =>
  target instanceof HTMLTextAreaElement &&
  target.classList.contains("excalidraw-wysiwyg");

/**
 * True when the element lost focus because the whole window or tab did, not
 * because focus moved elsewhere in the page. In that case the browser keeps
 * the element as `document.activeElement` and gives it focus back on return.
 */
const windowLostFocus = (element: HTMLElement): boolean =>
  !document.hasFocus() || document.activeElement === element;

/**
 * Keeps on-canvas text editing open while the window or tab is in the
 * background, so typing continues where it stopped after coming back.
 *
 * Excalidraw finishes text editing from the textarea's `onblur` handler, and
 * after a click in the properties panel also from a `blur` listener on
 * `window`. Both fire when the user switches to another window or tab. We
 * stop those two events before they reach Excalidraw. A blur caused by a
 * click elsewhere in the page is left alone and still finishes the edit.
 */
export const useKeepTextEditingOnWindowBlur = (): void => {
  useEffect(() => {
    // Blur does not bubble, but it is captured: stopping it at the document
    // keeps it from reaching the textarea's own `onblur`.
    const onElementBlur = (event: FocusEvent) => {
      if (isTextEditor(event.target) && windowLostFocus(event.target)) {
        event.stopImmediatePropagation();
      }
    };

    // Registered at mount without capture, so it runs before the listener
    // Excalidraw adds later during an edit, and after this app's own
    // capture-phase window blur listeners, which must keep running.
    const onWindowBlur = (event: FocusEvent) => {
      if (event.target === window && isTextEditor(document.activeElement)) {
        event.stopImmediatePropagation();
      }
    };

    document.addEventListener("blur", onElementBlur, true);
    window.addEventListener("blur", onWindowBlur);
    return () => {
      document.removeEventListener("blur", onElementBlur, true);
      window.removeEventListener("blur", onWindowBlur);
    };
  }, []);
};
