import {
  elementsOverlappingBBox,
  exportToBlob,
  exportToCanvas,
  exportToSvg,
} from "@excalidraw/excalidraw";
import { fitRect } from "./deckLayout";
import type {
  ExcalidrawFrameElement,
  NonDeletedExcalidrawElement,
} from "@excalidraw/excalidraw/element/types";
import { getArrowLabelCenter, getNestedFrameAreas } from "./slideModel";
import type {
  BinaryFiles,
  ExcalidrawImperativeAPI,
} from "@excalidraw/excalidraw/types";

/** Excalidraw's dark-mode export filter (THEME_FILTER, not exported). */
export const DARK_THEME_FILTER = "invert(93%) hue-rotate(180deg)";

/**
 * Elements shown on a frame's slide, in scene (z) order: the frame, every
 * element attached to it, unattached elements overlapping it (as Excalidraw's
 * own "export frame"), elements of nested frames overlapping it, and the text
 * label of any included container.
 *
 * Attached elements and labels are kept whatever their stored position:
 * Excalidraw places arrow labels from the arrow at render time, so a label's
 * saved x/y can be stale (e.g. after copying a frame) and fail the overlap
 * test, which made labels disappear from slides.
 */
const getSlideElements = (
  elements: readonly NonDeletedExcalidrawElement[],
  frame: ExcalidrawFrameElement,
): NonDeletedExcalidrawElement[] => {
  const included = new Set<string>([frame.id]);
  for (const element of elementsOverlappingBBox({
    elements,
    bounds: frame,
    type: "overlap",
  }) as NonDeletedExcalidrawElement[]) {
    if (!element.frameId) included.add(element.id);
  }
  for (const element of elements) {
    if (element.frameId === frame.id) included.add(element.id);
  }
  for (const [nestedId, area] of getNestedFrameAreas(elements, frame)) {
    const owned = elements.filter((element) => element.frameId === nestedId);
    for (const element of elementsOverlappingBBox({
      elements: owned,
      bounds: [area.x, area.y, area.x + area.width, area.y + area.height],
      type: "overlap",
    })) {
      included.add(element.id);
    }
  }
  for (const element of elements) {
    if (
      element.type === "text" &&
      element.containerId &&
      included.has(element.containerId)
    ) {
      included.add(element.id);
    }
  }
  const byId = new Map(elements.map((element) => [element.id, element]));
  return elements
    .filter((element) => included.has(element.id))
    .map((element) => withArrowLabelOnArrow(element, byId));
};

/**
 * Elements to render for a frame. Excalidraw's export drops every element
 * attached to another frame, which left the inner frame's area blank on an
 * overview slide (or a detail slide blank when the overview owns the content).
 * Those elements are returned as unattached copies, which it keeps. The copies
 * are no longer clipped to their own frame, so only use them for rendering.
 */
const getSlideExportElements = (
  elements: readonly NonDeletedExcalidrawElement[],
  frame: ExcalidrawFrameElement,
): NonDeletedExcalidrawElement[] =>
  getSlideElements(elements, frame).map((element) =>
    element.frameId && element.frameId !== frame.id
      ? { ...element, frameId: null }
      : element,
  );

/**
 * Elements to copy when duplicating a slide: its content and the frames nested
 * inside it with theirs, but no frame around or beside it. Content owned by
 * such a frame is attached to the slide itself.
 */
export const getSlideCopyElements = (
  elements: readonly NonDeletedExcalidrawElement[],
  frame: ExcalidrawFrameElement,
): NonDeletedExcalidrawElement[] => {
  const nested = getNestedFrameAreas(elements, frame);
  const area = frame.width * frame.height;
  const isFrame = (element: NonDeletedExcalidrawElement) =>
    element.type === "frame" || element.type === "magicframe";
  const copied = getSlideElements(elements, frame).filter(
    (element) =>
      !isFrame(element) ||
      element.id === frame.id ||
      (nested.has(element.id) && element.width * element.height < area),
  );
  const frameIds = new Set(copied.filter(isFrame).map(({ id }) => id));
  return copied.map((element) =>
    element.frameId && !frameIds.has(element.frameId)
      ? { ...element, frameId: frame.id }
      : element,
  );
};

/**
 * Copy of an arrow label moved onto its arrow. exportToSvg re-filters by
 * overlap with the frame and only then draws labels through their arrow, so a
 * label whose saved position is stale would be dropped; on the copy it
 * passes, and Excalidraw still computes the exact label position when drawing.
 */
const withArrowLabelOnArrow = (
  element: NonDeletedExcalidrawElement,
  byId: ReadonlyMap<string, NonDeletedExcalidrawElement>,
): NonDeletedExcalidrawElement => {
  if (element.type !== "text" || !element.containerId) return element;
  const container = byId.get(element.containerId);
  if (!container || container.type !== "arrow") return element;
  const center = getArrowLabelCenter(container);
  if (!center) return element;
  return {
    ...element,
    x: center[0] - element.width / 2,
    y: center[1] - element.height / 2,
  };
};

export type SlideBackground = { color: string; filter?: string };

/** Colour (and dark-mode filter) to paint around a slide so bars match it. */
export const getSlideBackground = (
  api: ExcalidrawImperativeAPI,
): SlideBackground => {
  const appState = api.getAppState();
  return {
    color: appState.viewBackgroundColor,
    filter: appState.theme === "dark" ? DARK_THEME_FILTER : undefined,
  };
};

/**
 * Renders one frame as an SVG from the live scene, or null if the frame no
 * longer exists. `inlineFonts` embeds the fonts, needed when the SVG is shown
 * as an <img> (which cannot use the page's fonts); thumbnails skip it.
 */
export const renderSlideSvg = async (
  api: ExcalidrawImperativeAPI,
  frameId: string,
  { inlineFonts }: { inlineFonts: boolean },
): Promise<SVGSVGElement | null> => {
  const elements = api.getSceneElements();
  const frame = elements.find((element) => element.id === frameId);
  if (!frame || frame.type !== "frame") return null;
  const appState = api.getAppState();
  const files = api.getFiles();
  const slideElements = getSlideExportElements(elements, frame);
  warnAboutMissingImages(frameId, slideElements, files);
  return exportToSvg({
    elements: slideElements,
    appState: {
      exportBackground: true,
      viewBackgroundColor: appState.viewBackgroundColor,
      exportWithDarkMode: appState.theme === "dark",
    },
    files,
    exportingFrame: frame,
    exportPadding: 0,
    ...(inlineFonts ? {} : { skipInliningFonts: true as const }),
  });
};

/**
 * Logs images on a slide whose file data is missing or not inline, the usual
 * reason an image is blank in a slide (Excalidraw renders nothing for it).
 */
const warnAboutMissingImages = (
  frameId: string,
  elements: readonly NonDeletedExcalidrawElement[],
  files: BinaryFiles,
) => {
  for (const element of elements) {
    if (element.type !== "image") continue;
    const file = element.fileId ? files[element.fileId] : undefined;
    if (!file || typeof file.dataURL !== "string") {
      console.warn("[slides] image has no file data", {
        frameId,
        elementId: element.id,
        fileId: element.fileId,
        status: element.status,
      });
    } else if (!file.dataURL.startsWith("data:")) {
      console.warn("[slides] image file is not inline data", {
        frameId,
        elementId: element.id,
        fileId: element.fileId,
        dataURL: file.dataURL.slice(0, 60),
      });
    }
  }
};

/**
 * Renders one frame as a PNG data URL (longest side `maxSize` px). Drawn on a
 * canvas in this window, so it uses the fonts already loaded here; used for
 * the presenter-view window, whose document has none of the editor's fonts.
 */
export const renderSlidePng = async (
  api: ExcalidrawImperativeAPI,
  frameId: string,
  maxSize: number,
): Promise<string | null> => {
  const elements = api.getSceneElements();
  const frame = elements.find((element) => element.id === frameId);
  if (!frame || frame.type !== "frame") return null;
  const appState = api.getAppState();
  const blob = await exportToBlob({
    elements: getSlideExportElements(elements, frame),
    appState: {
      exportBackground: true,
      viewBackgroundColor: appState.viewBackgroundColor,
      exportWithDarkMode: appState.theme === "dark",
    },
    files: api.getFiles(),
    exportingFrame: frame,
    exportPadding: 0,
    maxWidthOrHeight: maxSize,
    mimeType: "image/png",
  });
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () =>
      resolve(typeof reader.result === "string" ? reader.result : null);
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(blob);
  });
};

/**
 * Renders one frame as a full deck page: a `width` x `height` PNG data URL
 * with the frame fitted and centred on the drawing background (dark mode
 * included), as the presenter shows it. Null if the frame no longer exists.
 * Drawn on a canvas in this window, so the editor's fonts apply.
 */
export const renderDeckPage = async (
  api: ExcalidrawImperativeAPI,
  frameId: string,
  { width, height }: { width: number; height: number },
): Promise<string | null> => {
  const elements = api.getSceneElements();
  const frame = elements.find((element) => element.id === frameId);
  if (!frame || frame.type !== "frame") return null;
  const appState = api.getAppState();
  const fit = fitRect(frame, { width, height });
  const slide = await exportToCanvas({
    elements: getSlideExportElements(elements, frame),
    appState: {
      exportBackground: true,
      viewBackgroundColor: appState.viewBackgroundColor,
      exportWithDarkMode: appState.theme === "dark",
    },
    files: api.getFiles(),
    exportingFrame: frame,
    exportPadding: 0,
    getDimensions: () => ({
      width: Math.max(1, Math.round(fit.width)),
      height: Math.max(1, Math.round(fit.height)),
      scale: fit.scale,
    }),
  });
  const page = document.createElement("canvas");
  page.width = width;
  page.height = height;
  const context = page.getContext("2d");
  if (!context) return null;
  // Bars around the slide in the drawing background, with the same dark-mode
  // filter Excalidraw applies to the slide itself.
  const background = getSlideBackground(api);
  context.save();
  if (background.filter) context.filter = background.filter;
  context.fillStyle = background.color;
  context.fillRect(0, 0, width, height);
  context.restore();
  context.drawImage(
    slide,
    Math.round(fit.x),
    Math.round(fit.y),
    Math.round(fit.width),
    Math.round(fit.height),
  );
  return page.toDataURL("image/png");
};
