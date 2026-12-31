import { useEffect, useMemo, useSyncExternalStore } from "react";
import { CaptureUpdateAction, newElementWith } from "@excalidraw/excalidraw";
import type { ExcalidrawImperativeAPI } from "@excalidraw/excalidraw/types";
import {
  getFrameContent,
  getSlides,
  type FrameLike,
  type Slide,
} from "./slideModel";

export type SlidesSnapshot = {
  slides: Slide<FrameLike & { version?: number }>[];
  /** Per frame: changes when the frame or any of its children change. */
  contentKeys: ReadonlyMap<string, string>;
  /** Changes when thumbnails must be re-rendered for every slide. */
  renderKey: string;
};

const EMPTY: SlidesSnapshot = {
  slides: [],
  contentKeys: new Map(),
  renderKey: "",
};

const computeSnapshot = (
  api: ExcalidrawImperativeAPI,
  previous: SlidesSnapshot,
): SlidesSnapshot => {
  const elements = api.getSceneElements() as readonly any[];
  const slides = getSlides<FrameLike & { version?: number }>(elements);
  const contentKeys = new Map(
    slides.map((slide) => {
      const contentVersions = getFrameContent(elements, slide.frame)
        .map((element) => `${element.id}:${element.version}`)
        .join(",");
      return [slide.frameId, `${slide.frame.version ?? 0}|${contentVersions}`];
    }),
  );
  const appState = api.getAppState();
  const renderKey = `${appState.viewBackgroundColor}|${appState.theme}|${
    Object.keys(api.getFiles()).length
  }`;
  const signature = (snapshot: SlidesSnapshot) =>
    snapshot.renderKey +
    snapshot.slides
      .map((s) => `${s.frameId}@${snapshot.contentKeys.get(s.frameId)}`)
      .join(",");
  const next = { slides, contentKeys, renderKey };
  return signature(next) === signature(previous) ? previous : next;
};

const createSlidesStore = (api: ExcalidrawImperativeAPI | null) => {
  let snapshot = EMPTY;
  const refresh = () => {
    if (api) snapshot = computeSnapshot(api, snapshot);
    return snapshot;
  };
  refresh();
  return {
    subscribe: (notify: () => void) =>
      api
        ? api.onChange(() => {
            const before = snapshot;
            if (refresh() !== before) notify();
          })
        : () => {},
    getSnapshot: () => snapshot,
  };
};

/** Live ordered slide list for the given editor API (empty until ready). */
export const useSlides = (api: ExcalidrawImperativeAPI | null) => {
  const store = useMemo(() => createSlidesStore(api), [api]);
  return useSyncExternalStore(store.subscribe, store.getSnapshot);
};

const getSelectedFrameId = (api: ExcalidrawImperativeAPI): string | null => {
  const selected = api.getAppState().selectedElementIds;
  if (Object.keys(selected).length === 0) return null;
  const frameIds = new Set<string | null>();
  for (const element of api.getSceneElements()) {
    if (!selected[element.id]) continue;
    frameIds.add(element.type === "frame" ? element.id : element.frameId);
  }
  return frameIds.size === 1 ? [...frameIds][0] : null;
};

/**
 * Calls `onSelect` with the frame of the selected elements whenever the
 * selection changes, also from one element to another in the same frame.
 */
export const useFrameSelection = (
  api: ExcalidrawImperativeAPI | null,
  onSelect: (frameId: string) => void,
) => {
  useEffect(() => {
    if (!api) return;
    let previous = "";
    const check = () => {
      const frameId = getSelectedFrameId(api);
      const ids = Object.keys(api.getAppState().selectedElementIds);
      const selection = [frameId, ...ids].join();
      if (selection === previous) return;
      previous = selection;
      if (frameId) onSelect(frameId);
    };
    check();
    return api.onChange(check);
  }, [api, onSelect]);
};

/**
 * Writes new customData on several frames as one undoable scene update, so a
 * reorder is a single undo step and a single collaboration/save delta.
 */
export const applyFrameCustomData = (
  api: ExcalidrawImperativeAPI,
  patches: ReadonlyMap<string, Record<string, unknown>>,
) => {
  if (patches.size === 0) return;
  const elements = api.getSceneElementsIncludingDeleted();
  api.updateScene({
    elements: elements.map((element) => {
      const customData = patches.get(element.id);
      return customData ? newElementWith(element, { customData }) : element;
    }),
    captureUpdate: CaptureUpdateAction.IMMEDIATELY,
  });
};
