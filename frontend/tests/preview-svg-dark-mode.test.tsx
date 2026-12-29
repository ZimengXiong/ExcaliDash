import { describe, expect, it } from "vitest";
import {
  normalizeSvgElement,
  preserveRasterColorsInDarkSvg,
} from "../src/utils/previewSvg";
import { SCENE_RASTER_IMAGE_ID } from "../src/utils/renderPreview";

/**
 * Minimal Element stub for exercising SVG normalization and dark-mode filter
 * rewriting in Vitest's Node environment without pulling in jsdom.
 */
class FakeSvgNode {
  readonly tagName: string;
  readonly attrs = new Map<string, string>();
  readonly children: FakeSvgNode[] = [];
  parentElement: FakeSvgNode | null = null;
  ownerDocument: { getElementById: (id: string) => FakeSvgNode | null };

  constructor(
    tagName: string,
    attrs: Record<string, string> = {},
    children: FakeSvgNode[] = [],
  ) {
    this.tagName = tagName;
    for (const [k, v] of Object.entries(attrs)) this.attrs.set(k, v);
    this.ownerDocument = {
      getElementById: (id: string) => this.findById(id),
    };
    for (const child of children) {
      child.parentElement = this;
      this.children.push(child);
    }
    this.propagateOwnerDocument(this.ownerDocument);
  }

  private propagateOwnerDocument(doc: {
    getElementById: (id: string) => FakeSvgNode | null;
  }) {
    this.ownerDocument = doc;
    for (const child of this.children) child.propagateOwnerDocument(doc);
  }

  private findById(id: string): FakeSvgNode | null {
    if (this.attrs.get("id") === id) return this;
    for (const child of this.children) {
      const found = child.findById(id);
      if (found) return found;
    }
    return null;
  }

  getAttribute(name: string): string | null {
    return this.attrs.get(name) ?? null;
  }

  setAttribute(name: string, value: string): void {
    this.attrs.set(name, value);
  }

  removeAttribute(name: string): void {
    this.attrs.delete(name);
  }

  hasAttribute(name: string): boolean {
    return this.attrs.has(name);
  }

  private matchesSimpleSelector(selector: string): boolean {
    const trimmed = selector.trim();
    const attrMatch = trimmed.match(
      /^([a-zA-Z0-9_-]*)\[([^\]=]+)='([^']*)'\]$/,
    );
    if (attrMatch) {
      const [, tag, attr, val] = attrMatch;
      if (tag && this.tagName.toLowerCase() !== tag.toLowerCase()) return false;
      return this.attrs.get(attr) === val;
    }
    const hasAttrMatch = trimmed.match(/^\[([^\]]+)\]$/);
    if (hasAttrMatch) {
      return this.attrs.has(hasAttrMatch[1]);
    }
    if (trimmed.startsWith("#")) {
      return this.attrs.get("id") === trimmed.slice(1);
    }
    return this.tagName.toLowerCase() === trimmed.toLowerCase();
  }

  private matchesSelectorList(selector: string): boolean {
    return selector.split(",").some((part) => this.matchesSimpleSelector(part));
  }

  closest(selector: string): FakeSvgNode | null {
    if (this.matchesSelectorList(selector)) return this;
    return this.parentElement?.closest(selector) ?? null;
  }

  querySelectorAll(selector: string): FakeSvgNode[] {
    const out: FakeSvgNode[] = [];
    const walk = (node: FakeSvgNode) => {
      for (const child of node.children) {
        if (child.matchesSelectorList(selector)) out.push(child);
        walk(child);
      }
    };
    walk(this);
    return out;
  }

  querySelector(selector: string): FakeSvgNode | null {
    return this.querySelectorAll(selector)[0] ?? null;
  }

  get outerHTML(): string {
    const attrStr = Array.from(this.attrs.entries())
      .map(([k, v]) => ` ${k}="${v}"`)
      .join("");
    const inner = this.children.map((c) => c.outerHTML).join("");
    return `<${this.tagName}${attrStr}>${inner}</${this.tagName}>`;
  }
}

const el = (
  tag: string,
  attrs: Record<string, string> = {},
  children: FakeSvgNode[] = [],
) => new FakeSvgNode(tag, attrs, children);

const DARK_FILTER = "invert(93%) hue-rotate(180deg)";
const RASTER_COUNTER = "invert(100%) hue-rotate(180deg) saturate(1.25)";

describe("previewSvg dark-mode raster preservation", () => {
  it("tags top-level raster image groups while leaving vectors, SVG images, and whole-scene rasters untagged", () => {
    const svg = el("svg", { viewBox: "0 0 200 100", filter: DARK_FILTER }, [
      el("defs", {}, [
        el("symbol", { id: "img-png" }, [
          el("image", {
            href: "data:image/png;base64,AAAA",
            width: "100",
            height: "100",
          }),
        ]),
        el("symbol", { id: "img-svg" }, [
          el("image", {
            href: "data:image/svg+xml;base64,BBBB",
            width: "50",
            height: "50",
          }),
        ]),
      ]),
      el("rect", {
        x: "0",
        y: "0",
        width: "200",
        height: "100",
        fill: "#ffffff",
      }),
      el("g", { id: "vector-layer" }, [
        el("path", { d: "M0 0 L10 10", stroke: "#1e1e1e" }),
      ]),
      el("g", { id: "raster-layer" }, [
        el("use", { href: "#img-png", filter: RASTER_COUNTER }),
      ]),
      el("g", { id: "svg-image-layer" }, [el("use", { href: "#img-svg" })]),
      el("image", {
        id: SCENE_RASTER_IMAGE_ID,
        href: "data:image/webp;base64,CCCC",
        width: "200",
        height: "100",
      }),
    ]);

    normalizeSvgElement(svg as unknown as Element);

    expect(svg.hasAttribute("filter")).toBe(false);
    expect(
      svg.querySelector("#vector-layer")?.hasAttribute("data-preview-raster"),
    ).toBe(false);
    expect(
      svg.querySelector("#raster-layer")?.getAttribute("data-preview-raster"),
    ).toBe("true");
    expect(
      svg.querySelector("#raster-layer")?.children[0].hasAttribute("filter"),
    ).toBe(false);
    expect(
      svg
        .querySelector("#svg-image-layer")
        ?.hasAttribute("data-preview-raster"),
    ).toBe(false);
    expect(
      svg
        .querySelector(`#${SCENE_RASTER_IMAGE_ID}`)
        ?.hasAttribute("data-preview-raster"),
    ).toBe(false);
  });

  it("handles cropped, rounded, linked, frame-clipped, and mixed vector+raster groups safely", () => {
    const svg = el("svg", { viewBox: "0 0 200 100" }, [
      el("defs", {}, [
        el("symbol", { id: "photo" }, [
          el("image", {
            href: "data:image/png;base64,AAAA",
            width: "100",
            height: "100",
          }),
        ]),
      ]),
      // Cropped raster image with sibling <mask><rect/></mask> inside linked <a>
      el("a", { id: "linked-cropped" }, [
        el("mask", { id: "mask-image-crop-1" }, [
          el("rect", { x: "0", y: "0", width: "50", height: "50" }),
        ]),
        el("g", { mask: "url(#mask-image-crop-1)" }, [
          el("use", { href: "#photo" }),
        ]),
      ]),
      // Rounded raster image with <clipPath><rect/></clipPath>
      el("g", { id: "rounded-raster" }, [
        el("clipPath", { id: "image-clipPath-1" }, [
          el("rect", { x: "0", y: "0", width: "50", height: "50", rx: "8" }),
        ]),
        el("g", { "clip-path": "url(#image-clipPath-1)" }, [
          el("use", { href: "#photo" }),
        ]),
      ]),
      // Frame-clipped raster image
      el("g", { id: "frame-clipped", "clip-path": "url(#frame-1)" }, [
        el("g", {}, [el("use", { href: "#photo" })]),
      ]),
      // Mixed group containing both a vector <path> and a raster <use>
      el("g", { id: "mixed-group" }, [
        el("path", { d: "M0 0 L10 10" }),
        el("use", { id: "mixed-use", href: "#photo" }),
      ]),
      // Mixed group with <foreignObject> and a raster <use>
      el("g", { id: "foreign-mixed" }, [
        el("foreignObject", { width: "10", height: "10" }),
        el("use", { href: "#photo" }),
      ]),
    ]);

    normalizeSvgElement(svg as unknown as Element);

    expect(
      svg.querySelector("#linked-cropped")?.getAttribute("data-preview-raster"),
    ).toBe("true");
    expect(
      svg.querySelector("#rounded-raster")?.getAttribute("data-preview-raster"),
    ).toBe("true");
    expect(
      svg.querySelector("#frame-clipped")?.getAttribute("data-preview-raster"),
    ).toBe("true");
    // Mixed groups must NOT be tagged as raster-only; their nested <use> keeps
    // data-preview-raster so the fallback CSS rule counter-filters only the image.
    expect(
      svg.querySelector("#mixed-group")?.hasAttribute("data-preview-raster"),
    ).toBe(false);
    expect(
      svg.querySelector("#mixed-use")?.getAttribute("data-preview-raster"),
    ).toBe("true");
    expect(
      svg.querySelector("#foreign-mixed")?.hasAttribute("data-preview-raster"),
    ).toBe(false);
  });

  it("moves dark-mode SVG filter off root onto non-raster layers in preserveRasterColorsInDarkSvg", () => {
    const svg = el("svg", { viewBox: "0 0 200 100", filter: DARK_FILTER }, [
      el("defs", {}, [
        el("symbol", { id: "photo" }, [
          el("image", {
            href: "data:image/png;base64,AAAA",
            width: "100",
            height: "100",
          }),
        ]),
      ]),
      el("rect", {
        id: "bg",
        x: "0",
        y: "0",
        width: "200",
        height: "100",
        fill: "#ffffff",
      }),
      el("g", { id: "vector" }, [el("path", { d: "M0 0 L20 20" })]),
      el("g", { id: "photo-group" }, [
        el("use", { id: "photo-use", href: "#photo", filter: RASTER_COUNTER }),
      ]),
      // Mixed group keeps its counter-filter so it stays safe when the group is inverted.
      el("g", { id: "mixed" }, [
        el("path", { d: "M0 0 L5 5" }),
        el("use", { id: "mixed-use", href: "#photo", filter: RASTER_COUNTER }),
      ]),
    ]);

    preserveRasterColorsInDarkSvg(svg as unknown as Element);

    expect(svg.hasAttribute("filter")).toBe(false);
    expect(svg.querySelector("#bg")?.getAttribute("filter")).toBe(DARK_FILTER);
    expect(svg.querySelector("#vector")?.getAttribute("filter")).toBe(
      DARK_FILTER,
    );
    expect(svg.querySelector("#photo-group")?.hasAttribute("filter")).toBe(
      false,
    );
    expect(svg.querySelector("#photo-use")?.hasAttribute("filter")).toBe(false);
    expect(svg.querySelector("#mixed")?.getAttribute("filter")).toBe(
      DARK_FILTER,
    );
    expect(svg.querySelector("#mixed-use")?.getAttribute("filter")).toBe(
      RASTER_COUNTER,
    );
  });

  it("leaves vector-only dark-mode SVGs unchanged in preserveRasterColorsInDarkSvg", () => {
    const svg = el("svg", { viewBox: "0 0 100 100", filter: DARK_FILTER }, [
      el("g", { id: "vector" }, [el("path", { d: "M0 0 L10 10" })]),
    ]);

    preserveRasterColorsInDarkSvg(svg as unknown as Element);

    expect(svg.getAttribute("filter")).toBe(DARK_FILTER);
    expect(svg.querySelector("#vector")?.hasAttribute("filter")).toBe(false);
  });
});
