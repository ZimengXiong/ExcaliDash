import { useCallback, useRef, useState } from "react";

export const PANEL_WIDTH_DEFAULT = 380;
export const PANEL_WIDTH_MIN = 300;
const PANEL_WIDTH_MAX = 1000;
const PHONE_WIDTH = 640;
const STORAGE_KEY = "excalidash.slides.panelWidth";
const DOCKED_STORAGE_KEY = "excalidash.slides.docked";

export const clampPanelWidth = (width: number, viewportWidth: number) => {
  if (viewportWidth < PHONE_WIDTH) return viewportWidth;
  const max = Math.max(
    PANEL_WIDTH_MIN,
    Math.min(PANEL_WIDTH_MAX, Math.floor(viewportWidth * 0.85)),
  );
  if (!Number.isFinite(width)) return Math.min(PANEL_WIDTH_DEFAULT, max);
  return Math.round(Math.min(max, Math.max(PANEL_WIDTH_MIN, width)));
};

const readStoredWidth = () => {
  try {
    const stored = Number(window.localStorage.getItem(STORAGE_KEY));
    return stored > 0 ? stored : PANEL_WIDTH_DEFAULT;
  } catch {
    return PANEL_WIDTH_DEFAULT;
  }
};

/** Docked by default, so the panel stays open while drawing. */
const readStoredDocked = () => {
  try {
    return window.localStorage.getItem(DOCKED_STORAGE_KEY) !== "false";
  } catch {
    return true;
  }
};

const store = (key: string, value: string) => {
  try {
    window.localStorage.setItem(key, value);
  } catch {
    // storage unavailable: keep the value for this session only
  }
};

/**
 * When a sidebar is docked, Excalidraw narrows its UI layer (toolbars, menus)
 * by `--right-sidebar-width`, hard-coded to 302px on the editor container.
 * Overriding it on the UI layer keeps the toolbars clear of a resized panel.
 */
const getUiLayer = (sidebar: HTMLElement) =>
  sidebar
    .closest(".excalidraw")
    ?.querySelector<HTMLElement>(":scope .layer-ui__wrapper") ?? null;

/**
 * Width and docking of the Slides sidebar, remembered per browser. The width is
 * written as an inline style on the Excalidraw sidebar element (inline beats
 * Excalidraw's fixed `.sidebar` width). `previewWidth` changes only styles,
 * without a React render, so dragging stays smooth; `setWidth` commits and
 * persists.
 */
export const usePanelWidth = () => {
  const [width, setWidthState] = useState(() =>
    clampPanelWidth(readStoredWidth(), window.innerWidth),
  );
  const [docked, setDockedState] = useState(readStoredDocked);
  const elementRef = useRef<HTMLDivElement | null>(null);
  const uiLayerRef = useRef<HTMLElement | null>(null);

  const applyWidth = (px: number) => {
    elementRef.current?.style.setProperty("width", `${px}px`);
    uiLayerRef.current?.style.setProperty("--right-sidebar-width", `${px}px`);
  };

  const previewWidth = useCallback((next: number) => {
    const clamped = clampPanelWidth(next, window.innerWidth);
    applyWidth(clamped);
    return clamped;
  }, []);

  const setWidth = useCallback((next: number) => {
    const clamped = clampPanelWidth(next, window.innerWidth);
    applyWidth(clamped);
    setWidthState(clamped);
    store(STORAGE_KEY, String(clamped));
  }, []);

  const setDocked = useCallback((next: boolean) => {
    setDockedState(next);
    store(DOCKED_STORAGE_KEY, String(next));
  }, []);

  const sidebarRef = useCallback(
    (element: HTMLDivElement | null) => {
      // Closing the panel: give the UI layer back Excalidraw's own value.
      uiLayerRef.current?.style.removeProperty("--right-sidebar-width");
      elementRef.current = element;
      uiLayerRef.current = element && docked ? getUiLayer(element) : null;
      applyWidth(width);
    },
    [width, docked],
  );

  const getPanelWidth = useCallback(() => {
    const covered = elementRef.current?.getBoundingClientRect().width ?? 0;
    return covered < window.innerWidth ? covered : 0;
  }, []);

  return {
    width,
    setWidth,
    previewWidth,
    sidebarRef,
    docked,
    setDocked,
    getPanelWidth,
  };
};
