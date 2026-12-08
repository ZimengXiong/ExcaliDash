import type { ExcalidrawImperativeAPI } from "@excalidraw/excalidraw/types";
import {
  DECK_SIZES,
  deckFileName,
  toPptxImageData,
  type DeckRatio,
  type DeckSize,
} from "./deckLayout";
import { renderDeckPage } from "./renderSlide";
import { getSlides, getVisibleSlides } from "./slideModel";

/**
 * PDF and PPTX export of the included slides. Each page is one image of the
 * slide fitted on the drawing background (same rendering as the presenter);
 * PPTX slides carry the speaker notes. jsPDF and PptxGenJS are loaded only
 * when an export starts.
 */

export type DeckPage = { image: string; notes: string; title: string };

export type ExportProgress = (done: number, total: number) => void;

/** Renders every included slide as a deck page, in deck order. */
export const collectDeckPages = async (
  api: ExcalidrawImperativeAPI,
  deck: DeckSize,
  slideTitle: (n: number) => string,
  onProgress?: ExportProgress,
): Promise<DeckPage[]> => {
  const slides = getVisibleSlides(getSlides(api.getSceneElements()));
  const pages: DeckPage[] = [];
  onProgress?.(0, slides.length);
  for (const [index, slide] of slides.entries()) {
    const image = await renderDeckPage(api, slide.frameId, {
      width: deck.widthPx,
      height: deck.heightPx,
    });
    if (image) {
      pages.push({
        image,
        notes: slide.notes,
        title: slide.frame.name || slideTitle(index + 1),
      });
    }
    onProgress?.(index + 1, slides.length);
  }
  return pages;
};

/** The part of jsPDF used here (lets tests pass a fake). */
export type PdfDocument = {
  addPage: (
    format: [number, number],
    orientation: "landscape" | "portrait",
  ) => unknown;
  addImage: (
    data: string,
    format: string,
    x: number,
    y: number,
    width: number,
    height: number,
  ) => unknown;
  setProperties: (properties: { title?: string; creator?: string }) => unknown;
  save: (fileName: string) => unknown;
};
export type PdfConstructor = new (options: {
  orientation: "landscape" | "portrait";
  unit: "pt";
  format: [number, number];
  compress: boolean;
}) => PdfDocument;

/** One page per slide, the slide image covering the page. */
export const writePdf = (
  Pdf: PdfConstructor,
  pages: readonly DeckPage[],
  deck: DeckSize,
  title: string,
): PdfDocument => {
  const orientation = deck.widthPt >= deck.heightPt ? "landscape" : "portrait";
  const format: [number, number] = [deck.widthPt, deck.heightPt];
  const doc = new Pdf({ orientation, unit: "pt", format, compress: true });
  doc.setProperties({ title, creator: "ExcaliDash" });
  pages.forEach((page, index) => {
    if (index > 0) doc.addPage(format, orientation);
    doc.addImage(page.image, "PNG", 0, 0, deck.widthPt, deck.heightPt);
  });
  return doc;
};

/** The part of PptxGenJS used here (lets tests pass a fake). */
export type PptxSlide = {
  addImage: (options: {
    data: string;
    x: number;
    y: number;
    w: number;
    h: number;
    altText?: string;
  }) => unknown;
  addNotes: (notes: string) => unknown;
};
export type PptxPresentation = {
  layout: string;
  title: string;
  defineLayout: (layout: {
    name: string;
    width: number;
    height: number;
  }) => void;
  addSlide: () => PptxSlide;
  writeFile: (options: { fileName: string }) => Promise<unknown>;
};
export type PptxConstructor = new () => PptxPresentation;

/** One slide per page: the slide image full-bleed, plus speaker notes. */
export const writePptx = (
  Pptx: PptxConstructor,
  pages: readonly DeckPage[],
  deck: DeckSize,
  title: string,
): PptxPresentation => {
  const presentation = new Pptx();
  const layoutName = `EXCALIDASH_${deck.ratio.replace(":", "x")}`;
  presentation.defineLayout({
    name: layoutName,
    width: deck.widthIn,
    height: deck.heightIn,
  });
  presentation.layout = layoutName;
  presentation.title = title;
  for (const page of pages) {
    const slide = presentation.addSlide();
    slide.addImage({
      data: toPptxImageData(page.image),
      x: 0,
      y: 0,
      w: deck.widthIn,
      h: deck.heightIn,
      altText: page.title,
    });
    if (page.notes.trim()) slide.addNotes(page.notes);
  }
  return presentation;
};

export type ExportOptions = {
  ratio: DeckRatio;
  drawingName: string;
  slideTitle: (n: number) => string;
  onProgress?: ExportProgress;
};

/** Renders and downloads the deck as PDF. Returns the number of pages. */
export const exportDeckPdf = async (
  api: ExcalidrawImperativeAPI,
  { ratio, drawingName, slideTitle, onProgress }: ExportOptions,
) => {
  const deck = DECK_SIZES[ratio];
  const [{ jsPDF }, pages] = await Promise.all([
    import("jspdf"),
    collectDeckPages(api, deck, slideTitle, onProgress),
  ]);
  if (pages.length === 0) return 0;
  writePdf(jsPDF as unknown as PdfConstructor, pages, deck, drawingName).save(
    deckFileName(drawingName, "pdf"),
  );
  return pages.length;
};

/** Renders and downloads the deck as PPTX. Returns the number of slides. */
export const exportDeckPptx = async (
  api: ExcalidrawImperativeAPI,
  { ratio, drawingName, slideTitle, onProgress }: ExportOptions,
) => {
  const deck = DECK_SIZES[ratio];
  const [{ default: PptxGenJS }, pages] = await Promise.all([
    import("pptxgenjs"),
    collectDeckPages(api, deck, slideTitle, onProgress),
  ]);
  if (pages.length === 0) return 0;
  await writePptx(
    PptxGenJS as unknown as PptxConstructor,
    pages,
    deck,
    drawingName,
  ).writeFile({ fileName: deckFileName(drawingName, "pptx") });
  return pages.length;
};
