/**
 * Preserves exact RGB colors for embedded raster images in Excalidraw dark mode.
 *
 * Stock Excalidraw applies `filter: invert(93%) hue-rotate(180deg)` to the
 * entire live `<canvas>` in CSS and tries to cancel it out by drawing each
 * non-SVG raster image onto an 8-bit offscreen cache canvas with
 * `ctx.filter = "invert(100%) hue-rotate(180deg) saturate(1.25)"`. That first
 * pass clamps negative blue channels on bright yellows to 0 (turning vivid
 * yellows into tan/beige) and compresses highlights/skin tones.
 *
 * Excalidraw's own dark-mode PNG exporter (`exportToCanvas`) avoids this by
 * applying `invert(93%) hue-rotate(180deg)` in Canvas2D while drawing raster
 * images with `ctx.filter = "none"`. This helper brings the exact same model to
 * Excalidraw's live scene canvases (both `.static` and `NewElementCanvas`):
 *
 * 1. Intercepts Excalidraw's exact raster counter-filter on offscreen caches,
 *    keeping those canvases unfiltered (bit-exact RGB) and tagging them in a
 *    module-level WeakSet.
 * 2. Disables the CSS filter on `.excalidraw.theme--dark canvas.excalidraw__canvas:not(.interactive)`
 *    (leaving `.interactive` and all dark UI chrome untouched).
 * 3. Applies `invert(93%) hue-rotate(180deg)` in Canvas2D for every non-raster
 *    draw on dark scene canvases, and `none` when blitting tagged raster image
 *    canvases in their original z-order.
 * 4. Inverts opaque 1x1 `getImageData` eyedropper probes on dark scene canvases
 *    so Excalidraw's eyedropper still round-trips vector and background colors.
 */

export const EXCALIDRAW_DARK_THEME_FILTER = "invert(93%) hue-rotate(180deg)";
export const EXCALIDRAW_IMAGE_COUNTER_FILTER =
  "invert(100%) hue-rotate(180deg) saturate(1.25)";
export const DARK_CANVAS_FILTER_CLASS = "excalidash-dark-canvas-filter";

const FILTERED_DRAW_METHODS = [
  "fillRect",
  "strokeRect",
  "fill",
  "stroke",
  "fillText",
  "strokeText",
] as const;

type FilteredDrawMethod = (typeof FILTERED_DRAW_METHODS)[number];

// Module-level WeakSets so cached offscreen canvases survive teardown/reinstall
// alongside Excalidraw's own module-level element canvas cache, and DOM lookup
// of `.excalidraw` per scene canvas is amortized to O(1).
const trueColorImageCanvases = new WeakSet<HTMLCanvasElement>();
const excalidrawContainers = new WeakMap<HTMLCanvasElement, Element | null>();

/**
 * Exact algebraic inverse of CSS `invert(93%) hue-rotate(180deg)` in sRGB.
 * The W3C `hue-rotate(180deg)` matrix is its own inverse (M * M = I) and
 * commutes with `invert(93%)` because every row sums to 1.
 */
export const undoDarkThemeFilterRgb = (
  r: number,
  g: number,
  b: number,
): [number, number, number] => {
  const rn = r / 255;
  const gn = g / 255;
  const bn = b / 255;
  const hr = -0.574 * rn + 1.43 * gn + 0.144 * bn;
  const hg = 0.426 * rn + 0.43 * gn + 0.144 * bn;
  const hb = 0.426 * rn + 1.43 * gn - 0.856 * bn;
  const undoInvert = (value: number) =>
    Math.max(0, Math.min(255, Math.round(((0.93 - value) / 0.86) * 255)));
  return [undoInvert(hr), undoInvert(hg), undoInvert(hb)];
};

export const supportsCanvasFilter = (): boolean => {
  if (
    typeof document === "undefined" ||
    typeof CanvasRenderingContext2D === "undefined"
  ) {
    return false;
  }
  const descriptor = Object.getOwnPropertyDescriptor(
    CanvasRenderingContext2D.prototype,
    "filter",
  );
  if (!descriptor?.get || !descriptor?.set || !descriptor.configurable) {
    return false;
  }
  try {
    const canvas = document.createElement("canvas");
    const ctx = canvas.getContext("2d");
    if (!ctx) return false;
    ctx.filter = EXCALIDRAW_DARK_THEME_FILTER;
    return ctx.filter !== "none" && ctx.filter.length > 0;
  } catch {
    return false;
  }
};

const getExcalidrawContainer = (canvas: HTMLCanvasElement): Element | null => {
  let container = excalidrawContainers.get(canvas);
  if (
    container === undefined ||
    (container && container.isConnected === false)
  ) {
    container = canvas.closest(".excalidraw");
    excalidrawContainers.set(canvas, container);
  }
  return container;
};

/**
 * Matches Excalidraw's static scene canvas (`excalidraw__canvas static`) and
 * `NewElementCanvas` (`excalidraw__canvas`, used while placing/dragging a new
 * image), while excluding `.interactive` and detached export/cache canvases.
 */
const isDarkSceneCanvas = (
  canvas: HTMLCanvasElement | null | undefined,
): boolean => {
  if (
    !canvas ||
    !canvas.classList.contains("excalidraw__canvas") ||
    canvas.classList.contains("interactive")
  ) {
    return false;
  }
  const container = getExcalidrawContainer(canvas);
  return Boolean(container?.classList.contains("theme--dark"));
};

let activeConsumers = 0;
let teardownPatch: (() => void) | null = null;

const applyPatch = (): (() => void) => {
  const proto = CanvasRenderingContext2D.prototype;
  const origFilterDesc = Object.getOwnPropertyDescriptor(proto, "filter");
  if (
    !origFilterDesc?.get ||
    !origFilterDesc?.set ||
    !origFilterDesc.configurable
  ) {
    return () => undefined;
  }

  const getFilter = origFilterDesc.get;
  const setFilter = origFilterDesc.set;

  Object.defineProperty(proto, "filter", {
    configurable: true,
    enumerable: origFilterDesc.enumerable ?? true,
    get(this: CanvasRenderingContext2D) {
      return getFilter.call(this);
    },
    set(this: CanvasRenderingContext2D, value: string) {
      if (value === EXCALIDRAW_IMAGE_COUNTER_FILTER && this.canvas) {
        trueColorImageCanvases.add(this.canvas);
        setFilter.call(this, "none");
        return;
      }
      setFilter.call(this, value);
    },
  });

  const runWithFilter = <T>(
    ctx: CanvasRenderingContext2D,
    targetFilter: string,
    fn: () => T,
  ): T => {
    const prev = getFilter.call(ctx);
    if (prev === targetFilter) return fn();
    setFilter.call(ctx, targetFilter);
    try {
      return fn();
    } finally {
      setFilter.call(ctx, prev);
    }
  };

  const origDrawImage = proto.drawImage;
  proto.drawImage = function (
    this: CanvasRenderingContext2D,
    image: CanvasImageSource,
    ...rest: unknown[]
  ) {
    if (!isDarkSceneCanvas(this.canvas)) {
      return (origDrawImage as (...args: unknown[]) => void).call(
        this,
        image,
        ...rest,
      );
    }
    const targetFilter =
      typeof HTMLCanvasElement !== "undefined" &&
      image instanceof HTMLCanvasElement &&
      trueColorImageCanvases.has(image)
        ? "none"
        : EXCALIDRAW_DARK_THEME_FILTER;
    return runWithFilter(this, targetFilter, () =>
      (origDrawImage as (...args: unknown[]) => void).call(
        this,
        image,
        ...rest,
      ),
    );
  } as typeof proto.drawImage;

  const origDrawMethods = new Map<
    FilteredDrawMethod,
    (...args: unknown[]) => unknown
  >();
  for (const method of FILTERED_DRAW_METHODS) {
    const orig = proto[method] as (...args: unknown[]) => unknown;
    origDrawMethods.set(method, orig);
    (proto as unknown as Record<string, unknown>)[method] = function (
      this: CanvasRenderingContext2D,
      ...args: unknown[]
    ) {
      if (!isDarkSceneCanvas(this.canvas)) {
        return orig.apply(this, args);
      }
      return runWithFilter(this, EXCALIDRAW_DARK_THEME_FILTER, () =>
        orig.apply(this, args),
      );
    };
  }

  const origGetImageData = proto.getImageData;
  proto.getImageData = function (
    this: CanvasRenderingContext2D,
    sx: number,
    sy: number,
    sw: number,
    sh: number,
    settings?: ImageDataSettings,
  ) {
    const result =
      settings === undefined
        ? origGetImageData.call(this, sx, sy, sw, sh)
        : origGetImageData.call(this, sx, sy, sw, sh, settings);
    if (
      sw === 1 &&
      sh === 1 &&
      result.data.length >= 4 &&
      result.data[3] > 0 &&
      isDarkSceneCanvas(this.canvas)
    ) {
      const [r, g, b] = undoDarkThemeFilterRgb(
        result.data[0],
        result.data[1],
        result.data[2],
      );
      result.data[0] = r;
      result.data[1] = g;
      result.data[2] = b;
    }
    return result;
  };

  document.documentElement.classList.add(DARK_CANVAS_FILTER_CLASS);

  return () => {
    document.documentElement.classList.remove(DARK_CANVAS_FILTER_CLASS);
    Object.defineProperty(proto, "filter", origFilterDesc);
    proto.drawImage = origDrawImage;
    for (const [method, orig] of origDrawMethods) {
      (proto as unknown as Record<string, unknown>)[method] = orig;
    }
    proto.getImageData = origGetImageData;
  };
};

/**
 * Installs the dark-mode raster image fix with reference counting so multiple
 * mounted `<Excalidraw>` instances share a single patch and clean up cleanly.
 */
export const installDarkModeImageFix = (): (() => void) => {
  if (!supportsCanvasFilter()) return () => undefined;
  if (activeConsumers === 0) {
    teardownPatch = applyPatch();
  }
  activeConsumers++;
  let disposed = false;
  return () => {
    if (disposed) return;
    disposed = true;
    activeConsumers = Math.max(0, activeConsumers - 1);
    if (activeConsumers === 0 && teardownPatch) {
      const teardown = teardownPatch;
      teardownPatch = null;
      teardown();
    }
  };
};
