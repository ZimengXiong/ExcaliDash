import { describe, expect, it, vi } from "vitest";

vi.mock("../src/pages/editor/slides/renderSlide", () => ({
  renderDeckPage: vi.fn(),
}));

import {
  DECK_SIZES,
  deckFileName,
  fitRect,
  isDeckRatio,
  toPptxImageData,
} from "../src/pages/editor/slides/deckLayout";
import {
  writePdf,
  writePptx,
  type DeckPage,
  type PdfConstructor,
  type PptxConstructor,
} from "../src/pages/editor/slides/exportDeck";

const pages: DeckPage[] = [
  { image: "data:image/png;base64,AAA", notes: "First notes", title: "Intro" },
  { image: "data:image/png;base64,BBB", notes: "  ", title: "Slide 2" },
  { image: "data:image/png;base64,CCC", notes: "Last\nline two", title: "End" },
];

describe("deck layout", () => {
  it("uses PowerPoint page sizes, rendered at 2x points", () => {
    expect(DECK_SIZES["16:9"]).toMatchObject({
      widthPt: 960,
      heightPt: 540,
      widthPx: 1920,
      heightPx: 1080,
    });
    expect(DECK_SIZES["4:3"]).toMatchObject({
      widthIn: 10,
      heightIn: 7.5,
      widthPt: 720,
      heightPt: 540,
      widthPx: 1440,
      heightPx: 1080,
    });
    expect(isDeckRatio("4:3")).toBe(true);
    expect(isDeckRatio("21:9")).toBe(false);
  });

  it("fits a frame centred in the page", () => {
    // tall frame in a 16:9 page: full height, centred horizontally
    expect(
      fitRect({ width: 500, height: 1000 }, { width: 1920, height: 1080 }),
    ).toEqual({
      x: 690,
      y: 0,
      width: 540,
      height: 1080,
      scale: 1.08,
    });
    // wide frame: full width, centred vertically
    const wide = fitRect(
      { width: 4000, height: 1000 },
      { width: 1920, height: 1080 },
    );
    expect(wide.width).toBe(1920);
    expect(wide.height).toBe(480);
    expect(wide.y).toBe(300);
    // degenerate frame: whole page
    expect(
      fitRect({ width: 0, height: 10 }, { width: 100, height: 50 }),
    ).toMatchObject({
      width: 100,
      height: 50,
    });
  });

  it("builds safe file names", () => {
    expect(deckFileName("Moonshot HLD", "pdf")).toBe("Moonshot HLD.pdf");
    expect(deckFileName('a/b:c*?"<>|d', "pptx")).toBe("a b c d.pptx");
    expect(deckFileName("line\nbreak\ttab", "pdf")).toBe("line break tab.pdf");
    expect(deckFileName("   ", "pdf")).toBe("slides.pdf");
    expect(deckFileName("...hidden", "pdf")).toBe("hidden.pdf");
    expect(deckFileName("x".repeat(300), "pdf")).toHaveLength(124);
  });

  it("strips the data: prefix for PptxGenJS", () => {
    expect(toPptxImageData("data:image/png;base64,AAA")).toBe(
      "image/png;base64,AAA",
    );
    expect(toPptxImageData("image/png;base64,AAA")).toBe(
      "image/png;base64,AAA",
    );
  });
});

describe("PDF writer", () => {
  it("writes one full-page image per slide on 16:9 pages", () => {
    const calls: unknown[][] = [];
    let options: unknown;
    class FakePdf {
      constructor(o: unknown) {
        options = o;
      }
      addPage = (...args: unknown[]) => calls.push(["addPage", ...args]);
      addImage = (...args: unknown[]) => calls.push(["addImage", ...args]);
      setProperties = (...args: unknown[]) => calls.push(["props", ...args]);
      save = (...args: unknown[]) => calls.push(["save", ...args]);
    }
    writePdf(
      FakePdf as unknown as PdfConstructor,
      pages,
      DECK_SIZES["16:9"],
      "Deck",
    );
    expect(options).toEqual({
      orientation: "landscape",
      unit: "pt",
      format: [960, 540],
      compress: true,
    });
    expect(calls).toEqual([
      ["props", { title: "Deck", creator: "ExcaliDash" }],
      ["addImage", "data:image/png;base64,AAA", "PNG", 0, 0, 960, 540],
      ["addPage", [960, 540], "landscape"],
      ["addImage", "data:image/png;base64,BBB", "PNG", 0, 0, 960, 540],
      ["addPage", [960, 540], "landscape"],
      ["addImage", "data:image/png;base64,CCC", "PNG", 0, 0, 960, 540],
    ]);
  });
});

describe("PPTX writer", () => {
  it("writes full-bleed slides with speaker notes on a 4:3 layout", () => {
    const slides: { images: unknown[]; notes: string[] }[] = [];
    let layout: unknown;
    class FakePptx {
      layout = "";
      title = "";
      defineLayout = (l: unknown) => {
        layout = l;
      };
      addSlide = () => {
        const slide = { images: [] as unknown[], notes: [] as string[] };
        slides.push(slide);
        return {
          addImage: (o: unknown) => slide.images.push(o),
          addNotes: (n: string) => slide.notes.push(n),
        };
      };
      writeFile = async () => undefined;
    }
    const pptx = writePptx(
      FakePptx as unknown as PptxConstructor,
      pages,
      DECK_SIZES["4:3"],
      "Deck",
    );
    expect(layout).toEqual({ name: "EXCALIDASH_4x3", width: 10, height: 7.5 });
    expect(pptx.layout).toBe("EXCALIDASH_4x3");
    expect(pptx.title).toBe("Deck");
    expect(slides).toHaveLength(3);
    expect(slides[0].images).toEqual([
      {
        data: "image/png;base64,AAA",
        x: 0,
        y: 0,
        w: 10,
        h: 7.5,
        altText: "Intro",
      },
    ]);
    expect(slides.map((s) => s.notes)).toEqual([
      ["First notes"],
      [],
      ["Last\nline two"],
    ]);
  });
});
