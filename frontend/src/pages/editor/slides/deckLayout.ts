/**
 * Deck geometry for exports. Pure, unit-tested.
 *
 * Pages use PowerPoint's own sizes (16:9 = 13.33 x 7.5 in, 4:3 = 10 x 7.5 in),
 * so PDF pages and PPTX slides match. Images are rendered at 2x the page size
 * in points (1 pt = 1/72 in), e.g. 1920 x 1080 px for a 16:9 page.
 */

export type DeckRatio = "16:9" | "4:3";

export type DeckSize = {
  ratio: DeckRatio;
  /** Page size in inches (PPTX). */
  widthIn: number;
  heightIn: number;
  /** Page size in points (PDF). */
  widthPt: number;
  heightPt: number;
  /** Rendered image size in pixels (2x the points). */
  widthPx: number;
  heightPx: number;
};

const make = (
  ratio: DeckRatio,
  widthIn: number,
  heightIn: number,
): DeckSize => ({
  ratio,
  widthIn,
  heightIn,
  widthPt: Math.round(widthIn * 72),
  heightPt: Math.round(heightIn * 72),
  widthPx: Math.round(widthIn * 72 * 2),
  heightPx: Math.round(heightIn * 72 * 2),
});

export const DECK_SIZES: Record<DeckRatio, DeckSize> = {
  "16:9": make("16:9", 13.333, 7.5),
  "4:3": make("4:3", 10, 7.5),
};

export const isDeckRatio = (value: unknown): value is DeckRatio =>
  value === "16:9" || value === "4:3";

/** Largest rectangle with the source's proportions inside the box, centred. */
export const fitRect = (
  source: { width: number; height: number },
  box: { width: number; height: number },
) => {
  if (!(source.width > 0 && source.height > 0)) {
    return { x: 0, y: 0, width: box.width, height: box.height, scale: 1 };
  }
  const scale = Math.min(box.width / source.width, box.height / source.height);
  const width = source.width * scale;
  const height = source.height * scale;
  return {
    x: (box.width - width) / 2,
    y: (box.height - height) / 2,
    width,
    height,
    scale,
  };
};

/**
 * File name for an exported deck: the drawing name without characters that
 * are invalid in file names, "slides" when empty.
 */
export const deckFileName = (
  drawingName: string,
  extension: "pdf" | "pptx",
) => {
  const printable = [...drawingName]
    .map((char) => (char.charCodeAt(0) < 32 ? " " : char))
    .join("");
  const base = printable
    .replace(/[\\/:*?"<>|]+/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .replace(/^\.+/, "")
    .slice(0, 120)
    .trim();
  return `${base || "slides"}.${extension}`;
};

/** PptxGenJS wants base64 images as "image/png;base64,…" (no "data:"). */
export const toPptxImageData = (dataUrl: string) =>
  dataUrl.startsWith("data:") ? dataUrl.slice("data:".length) : dataUrl;
