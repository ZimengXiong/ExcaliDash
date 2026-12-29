import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  DARK_CANVAS_FILTER_CLASS,
  EXCALIDRAW_DARK_THEME_FILTER,
  EXCALIDRAW_IMAGE_COUNTER_FILTER,
  installDarkModeImageFix,
  supportsCanvasFilter,
  undoDarkThemeFilterRgb,
} from "../src/pages/editor/darkModeImageFix";

class FakeContainer {
  private classes: Set<string>;
  isConnected = true;
  classList: {
    contains: (cls: string) => boolean;
    add: (cls: string) => void;
    remove: (cls: string) => void;
  };

  constructor(classes: string[] = ["excalidraw"]) {
    this.classes = new Set(classes);
    this.classList = {
      contains: (cls: string) => this.classes.has(cls),
      add: (cls: string) => {
        this.classes.add(cls);
      },
      remove: (cls: string) => {
        this.classes.delete(cls);
      },
    };
  }
}

class FakeCanvas {
  classList: { contains: (cls: string) => boolean };
  private classes: Set<string>;
  private container: FakeContainer | null;

  constructor(classes: string[] = [], container: FakeContainer | null = null) {
    this.classes = new Set(classes);
    this.container = container;
    this.classList = {
      contains: (cls: string) => this.classes.has(cls),
    };
  }

  closest(selector: string) {
    if (selector === ".excalidraw") return this.container;
    if (
      selector === ".excalidraw.theme--dark" &&
      this.container?.classList.contains("theme--dark")
    ) {
      return this.container;
    }
    return null;
  }

  getContext() {
    return new FakeCtx(this);
  }
}

class FakeCtx {
  canvas: FakeCanvas;
  _filter = "none";
  recordedFilters: Array<{ method: string; filter: string }> = [];
  nextPixel: [number, number, number, number] = [18, 18, 18, 255];

  constructor(canvas: FakeCanvas) {
    this.canvas = canvas;
  }

  get filter(): string {
    return this._filter;
  }

  set filter(value: string) {
    this._filter = value;
  }

  drawImage(_source: unknown) {
    this.recordedFilters.push({ method: "drawImage", filter: this._filter });
  }

  fillRect() {
    this.recordedFilters.push({ method: "fillRect", filter: this._filter });
  }

  strokeRect() {
    this.recordedFilters.push({ method: "strokeRect", filter: this._filter });
  }

  fill() {
    this.recordedFilters.push({ method: "fill", filter: this._filter });
  }

  stroke() {
    this.recordedFilters.push({ method: "stroke", filter: this._filter });
  }

  fillText() {
    this.recordedFilters.push({ method: "fillText", filter: this._filter });
  }

  strokeText() {
    this.recordedFilters.push({ method: "strokeText", filter: this._filter });
  }

  getImageData(_sx: number, _sy: number, sw: number, sh: number) {
    return {
      width: sw,
      height: sh,
      data: new Uint8ClampedArray(this.nextPixel),
    };
  }
}

let htmlClasses: Set<string>;

beforeEach(() => {
  htmlClasses = new Set();
  vi.stubGlobal("HTMLCanvasElement", FakeCanvas);
  vi.stubGlobal("CanvasRenderingContext2D", FakeCtx);
  vi.stubGlobal("document", {
    documentElement: {
      classList: {
        add: (name: string) => htmlClasses.add(name),
        remove: (name: string) => htmlClasses.delete(name),
      },
    },
    createElement: (tag: string) =>
      tag === "canvas" ? new FakeCanvas() : null,
  });
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("darkModeImageFix", () => {
  it("keeps tagged raster offscreen canvases unfiltered while inverting vectors and backgrounds on dark scene canvases", () => {
    expect(supportsCanvasFilter()).toBe(true);
    const dispose = installDarkModeImageFix();
    expect(htmlClasses.has(DARK_CANVAS_FILTER_CLASS)).toBe(true);

    // 1. Offscreen raster image cache canvas: counter-filter is intercepted -> "none".
    const rasterCache = new FakeCanvas();
    const rasterCtx = rasterCache.getContext();
    rasterCtx.filter = EXCALIDRAW_IMAGE_COUNTER_FILTER;
    expect(rasterCtx.filter).toBe("none");

    // 2. Offscreen vector cache canvas: untouched.
    const vectorCache = new FakeCanvas();
    const vectorCtx = vectorCache.getContext();
    expect(vectorCtx.filter).toBe("none");

    const darkContainer = new FakeContainer(["excalidraw", "theme--dark"]);

    // 3. Dark static canvas: background + vectors get DARK_THEME_FILTER, raster gets "none".
    const darkStatic = new FakeCanvas(
      ["excalidraw__canvas", "static"],
      darkContainer,
    );
    const staticCtx = darkStatic.getContext();
    staticCtx.fillRect();
    staticCtx.stroke();
    staticCtx.drawImage(vectorCache);
    staticCtx.drawImage(rasterCache);

    expect(staticCtx.recordedFilters).toEqual([
      { method: "fillRect", filter: EXCALIDRAW_DARK_THEME_FILTER },
      { method: "stroke", filter: EXCALIDRAW_DARK_THEME_FILTER },
      { method: "drawImage", filter: EXCALIDRAW_DARK_THEME_FILTER },
      { method: "drawImage", filter: "none" },
    ]);
    expect(staticCtx.filter).toBe("none");

    // 4. Excalidraw's NewElementCanvas (`excalidraw__canvas` without .static or
    // .interactive) also receives the fix so newly placed images aren't inverted.
    const newElementCanvas = new FakeCanvas(
      ["excalidraw__canvas"],
      darkContainer,
    );
    const newElementCtx = newElementCanvas.getContext();
    newElementCtx.drawImage(vectorCache);
    newElementCtx.drawImage(rasterCache);
    expect(newElementCtx.recordedFilters).toEqual([
      { method: "drawImage", filter: EXCALIDRAW_DARK_THEME_FILTER },
      { method: "drawImage", filter: "none" },
    ]);

    // 5. Toggling dark -> light on the container immediately disables filtering.
    darkContainer.classList.remove("theme--dark");
    staticCtx.recordedFilters = [];
    staticCtx.fillRect();
    staticCtx.drawImage(vectorCache);
    expect(staticCtx.recordedFilters).toEqual([
      { method: "fillRect", filter: "none" },
      { method: "drawImage", filter: "none" },
    ]);

    // 6. Interactive canvas in dark mode is completely untouched (keeps CSS filter).
    darkContainer.classList.add("theme--dark");
    const darkInteractive = new FakeCanvas(
      ["excalidraw__canvas", "interactive"],
      darkContainer,
    );
    const interactiveCtx = darkInteractive.getContext();
    interactiveCtx.stroke();
    expect(interactiveCtx.recordedFilters).toEqual([
      { method: "stroke", filter: "none" },
    ]);

    dispose();
    expect(htmlClasses.has(DARK_CANVAS_FILTER_CLASS)).toBe(false);
  });

  it("inverts opaque 1x1 eyedropper getImageData samples on dark scene canvases only", () => {
    const dispose = installDarkModeImageFix();
    const darkContainer = new FakeContainer(["excalidraw", "theme--dark"]);
    const lightContainer = new FakeContainer(["excalidraw"]);
    const darkStatic = new FakeCanvas(
      ["excalidraw__canvas", "static"],
      darkContainer,
    );
    const darkCtx = darkStatic.getContext();
    // #121212 (18, 18, 18) is #FFFFFF after invert(93%) hue-rotate(180deg).
    const probe = darkCtx.getImageData(10, 10, 1, 1);
    expect(Array.from(probe.data)).toEqual([255, 255, 255, 255]);

    // Fully transparent samples stay untouched.
    darkCtx.nextPixel = [0, 0, 0, 0];
    const transparentProbe = darkCtx.getImageData(10, 10, 1, 1);
    expect(Array.from(transparentProbe.data)).toEqual([0, 0, 0, 0]);

    // Multi-pixel reads are untouched.
    darkCtx.nextPixel = [18, 18, 18, 255];
    const region = darkCtx.getImageData(0, 0, 2, 2);
    expect(Array.from(region.data)).toEqual([18, 18, 18, 255]);

    // Light canvases are untouched.
    const lightStatic = new FakeCanvas(
      ["excalidraw__canvas", "static"],
      lightContainer,
    );
    const lightProbe = lightStatic.getContext().getImageData(10, 10, 1, 1);
    expect(Array.from(lightProbe.data)).toEqual([18, 18, 18, 255]);

    dispose();
  });

  it("round-trips dark-mode vector colors via undoDarkThemeFilterRgb", () => {
    // #ffffff -> invert(93%) -> #121212 (18,18,18) -> undo -> #ffffff (255,255,255)
    expect(undoDarkThemeFilterRgb(18, 18, 18)).toEqual([255, 255, 255]);
    // #1e1e1e (30,30,30) -> invert(93%) -> #d3d3d3 (211,211,211) -> undo -> #1e1e1e (30,30,30)
    expect(undoDarkThemeFilterRgb(211, 211, 211)).toEqual([30, 30, 30]);
  });

  it("ref-counts concurrent installs and cleanly restores original methods on final dispose", () => {
    const origDrawImage = FakeCtx.prototype.drawImage;
    const origFilterDesc = Object.getOwnPropertyDescriptor(
      FakeCtx.prototype,
      "filter",
    );
    const disposeA = installDarkModeImageFix();
    const disposeB = installDarkModeImageFix();
    expect(FakeCtx.prototype.drawImage).not.toBe(origDrawImage);

    // Calling disposeA twice only decrements once.
    disposeA();
    disposeA();
    expect(htmlClasses.has(DARK_CANVAS_FILTER_CLASS)).toBe(true);
    expect(FakeCtx.prototype.drawImage).not.toBe(origDrawImage);

    disposeB();
    expect(htmlClasses.has(DARK_CANVAS_FILTER_CLASS)).toBe(false);
    expect(FakeCtx.prototype.drawImage).toBe(origDrawImage);
    expect(
      Object.getOwnPropertyDescriptor(FakeCtx.prototype, "filter"),
    ).toEqual(origFilterDesc);
  });

  it("is a safe no-op when CanvasRenderingContext2D.filter is unavailable or non-configurable", () => {
    vi.stubGlobal("CanvasRenderingContext2D", undefined);
    expect(supportsCanvasFilter()).toBe(false);
    const dispose = installDarkModeImageFix();
    expect(htmlClasses.has(DARK_CANVAS_FILTER_CLASS)).toBe(false);
    dispose();

    class NonConfigurableCtx extends FakeCtx {}
    Object.defineProperty(NonConfigurableCtx.prototype, "filter", {
      configurable: false,
      get() {
        return "none";
      },
      set() {},
    });
    vi.stubGlobal("CanvasRenderingContext2D", NonConfigurableCtx);
    expect(supportsCanvasFilter()).toBe(false);
    const disposeNonConfig = installDarkModeImageFix();
    expect(htmlClasses.has(DARK_CANVAS_FILTER_CLASS)).toBe(false);
    disposeNonConfig();
  });
});
