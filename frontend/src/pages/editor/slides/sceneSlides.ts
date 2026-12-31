import {
  CaptureUpdateAction,
  newElementWith,
  restoreElements,
} from "@excalidraw/excalidraw";
import type {
  ExcalidrawElement,
  ExcalidrawFrameElement,
} from "@excalidraw/excalidraw/element/types";
import type { ExcalidrawImperativeAPI } from "@excalidraw/excalidraw/types";
import { createDroppedId } from "../droppedImages";
import { prepareSceneElementsForAppend } from "../droppedScenes";
import { getSlideCopyElements } from "./renderSlide";
import {
  findFreeSpot,
  getSlideDeletePatches,
  insertAfter,
  SLIDE_SIZE,
} from "./slideEdits";
import { computeOrderPatches, getSlides } from "./slideModel";

const FRAME_STYLE = {
  strokeColor: "#bbb",
  strokeWidth: 2,
  strokeStyle: "solid",
  fillStyle: "solid",
  backgroundColor: "transparent",
  roughness: 0,
  roundness: null,
} as const;

const findFrame = (api: ExcalidrawImperativeAPI, frameId: string | null) =>
  api
    .getSceneElements()
    .find(
      (element): element is ExcalidrawFrameElement & typeof element =>
        element.id === frameId && element.type === "frame",
    );

const insertSlideElements = (
  api: ExcalidrawImperativeAPI,
  added: readonly ExcalidrawElement[],
  frameId: string,
  afterFrameId: string | null,
) => {
  const orderedIds = insertAfter(
    getSlides(api.getSceneElements()).map((slide) => slide.frameId),
    frameId,
    afterFrameId,
  );
  const elements = [...api.getSceneElementsIncludingDeleted(), ...added];
  const patches = computeOrderPatches(elements, orderedIds);
  api.updateScene({
    elements: elements.map((element) => {
      const customData = patches.get(element.id);
      return customData ? newElementWith(element, { customData }) : element;
    }),
    captureUpdate: CaptureUpdateAction.IMMEDIATELY,
  });
};

const viewportCenter = (api: ExcalidrawImperativeAPI) => {
  const { width, height, zoom, scrollX, scrollY } = api.getAppState();
  return {
    x: width / 2 / zoom.value - scrollX,
    y: height / 2 / zoom.value - scrollY,
  };
};

export const addSlide = (
  api: ExcalidrawImperativeAPI,
  afterFrameId: string | null,
): string => {
  const previous = findFrame(api, afterFrameId);
  const { width, height } = previous ?? SLIDE_SIZE;
  const center = viewportCenter(api);
  const spot = findFreeSpot(api.getSceneElements(), {
    x: previous ? previous.x : center.x - width / 2,
    y: previous ? previous.y : center.y - height / 2,
    width,
    height,
  });
  const id = createDroppedId();
  const frame = { ...FRAME_STYLE, ...spot, id, type: "frame", width, height };
  insertSlideElements(
    api,
    restoreElements([frame as unknown as ExcalidrawFrameElement], null),
    id,
    afterFrameId,
  );
  return id;
};

export const duplicateSlide = (
  api: ExcalidrawImperativeAPI,
  frameId: string,
): string | null => {
  const frame = findFrame(api, frameId);
  if (!frame) return null;
  const page = new URL(window.location.href);
  const originals = getSlideCopyElements(api.getSceneElements(), frame);
  const copies = prepareSceneElementsForAppend(originals, {
    bounds: [frame.x, frame.y, frame.x + frame.width, frame.y + frame.height],
    origin: findFreeSpot(api.getSceneElements(), frame),
    createId: createDroppedId,
    destination: page,
    source: page.href,
  }) as ExcalidrawElement[];
  // Copies keep the order; there can be nested frames before the slide's own.
  const copy = copies[originals.findIndex(({ id }) => id === frameId)];
  if (!copy) return null;
  insertSlideElements(api, copies, copy.id, frameId);
  return copy.id;
};

export const deleteSlide = (api: ExcalidrawImperativeAPI, frameId: string) => {
  const elements = api.getSceneElementsIncludingDeleted();
  const patches = getSlideDeletePatches(elements, frameId);
  api.updateScene({
    elements: elements.map((element) => {
      const patch = patches.get(element.id);
      return patch ? newElementWith(element, patch) : element;
    }),
    captureUpdate: CaptureUpdateAction.IMMEDIATELY,
  });
};
