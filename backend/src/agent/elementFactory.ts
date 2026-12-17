import crypto from "crypto";
import { STYLE_KEYS } from "./opSchemas";
import type { OpError } from "./opSchemas";

// Excalidraw ids are nanoid-style tokens. Any collision-free `[\w-]` string is
// a valid id; we mint one with crypto rather than pulling in a transitive dep.
const ID_ALPHABET =
  "0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz_-";

export const genId = (): string => {
  const bytes = crypto.randomBytes(21);
  let out = "";
  for (let i = 0; i < bytes.length; i++) {
    out += ID_ALPHABET[bytes[i] & 63];
  }
  return out;
};

export const genNonce = (): number => crypto.randomInt(0, 2 ** 31);
export const genSeed = (): number => crypto.randomInt(0, 2 ** 31);

export type ExcalidrawElement = Record<string, any>;

const baseElement = (
  type: string,
  x: number,
  y: number,
  width: number,
  height: number,
): ExcalidrawElement => ({
  id: genId(),
  type,
  x,
  y,
  width,
  height,
  angle: 0,
  strokeColor: "#1e1e1e",
  backgroundColor: "transparent",
  fillStyle: "solid",
  strokeWidth: 2,
  strokeStyle: "solid",
  roughness: 1,
  opacity: 100,
  groupIds: [],
  frameId: null,
  roundness: null,
  seed: genSeed(),
  version: 1,
  versionNonce: genNonce(),
  isDeleted: false,
  boundElements: null,
  updated: Date.now(),
  link: null,
  locked: false,
});

export const createShapeElement = (
  shape: string,
  x: number,
  y: number,
  w: number,
  h: number,
): ExcalidrawElement => {
  const el = baseElement(shape, x, y, w, h);
  if (shape === "frame") {
    el.name = null;
    el.backgroundColor = "transparent";
  }
  return el;
};

const LINE_HEIGHT = 1.25;
// Rough average glyph width of Excalidraw's hand-drawn font, as a fraction of
// the font size. Only used to size and wrap labels before the editor measures.
const CHAR_WIDTH = 0.55;
// Excalidraw's BOUND_TEXT_PADDING: the space it keeps between a label and its
// container on every side.
const BOUND_TEXT_PADDING = 5;

/** Estimated size of `text` at `fontSize`, as createTextElement lays it out. */
export const measureText = (text: string, fontSize: number) => {
  const lines = text.split("\n");
  return {
    width: Math.max(
      10,
      lines.reduce((m, l) => Math.max(m, l.length), 0) * fontSize * CHAR_WIDTH,
    ),
    height: Math.ceil(fontSize * LINE_HEIGHT * lines.length),
  };
};

export const createTextElement = (
  x: number,
  y: number,
  text: string,
  containerId: string | null = null,
  // Callers that size a container around its label need the same font size the
  // measurement used, so it has to be settable rather than fixed at 20.
  fontSize = 20,
): ExcalidrawElement => {
  const { width, height } = measureText(text, fontSize);
  const el = baseElement("text", x, y, width, height);
  el.text = text;
  el.originalText = text;
  el.fontSize = fontSize;
  el.fontFamily = 1;
  el.textAlign = containerId ? "center" : "left";
  el.verticalAlign = containerId ? "middle" : "top";
  el.containerId = containerId;
  el.lineHeight = LINE_HEIGHT;
  el.autoResize = true;
  return el;
};

/** Greedy word wrap to at most `maxChars` per line; overlong words are split. */
const wrapText = (text: string, maxChars: number): string => {
  const out: string[] = [];
  for (const paragraph of text.split("\n")) {
    let line = "";
    for (const raw of paragraph.split(" ")) {
      let word = raw;
      // The width per character is an estimate, so a word only slightly over
      // the limit is kept whole: splitting "(Terminal)" into "(Terminal" and
      // ")" looks far worse than a few pixels of overhang.
      while (word.length > Math.ceil(maxChars * 1.25)) {
        if (line) {
          out.push(line);
          line = "";
        }
        out.push(word.slice(0, maxChars));
        word = word.slice(maxChars);
      }
      if (!line) line = word;
      else if (line.length + 1 + word.length <= maxChars) line += " " + word;
      else {
        out.push(line);
        line = word;
      }
    }
    out.push(line);
  }
  return out.join("\n");
};

// The box Excalidraw lets a bound label use inside each container shape
// (getBoundTextMaxWidth / getBoundTextMaxHeight).
const innerSize = (type: string, width: number, height: number) => {
  const pad = BOUND_TEXT_PADDING * 2;
  if (type === "ellipse")
    return {
      width: Math.round((width / 2) * Math.SQRT2) - pad,
      height: Math.round((height / 2) * Math.SQRT2) - pad,
    };
  if (type === "diamond")
    return {
      width: Math.round(width / 2) - pad,
      height: Math.round(height / 2) - pad,
    };
  return { width: width - pad, height: height - pad };
};

/**
 * Give a shape's label `text`, laid out the way Excalidraw lays out bound text:
 * wrapped to the container's inner width, the container grown downwards if the
 * text is taller than it, and the label centred in it.
 *
 * Excalidraw only re-flows a bound label when its container is edited, so a
 * label stored at the wrong size or position stays wrong until someone touches
 * the shape. Returns true when the container had to grow.
 */
export const fitLabelInContainer = (
  label: ExcalidrawElement,
  container: ExcalidrawElement,
  text: string,
): boolean => {
  const fontSize = typeof label.fontSize === "number" ? label.fontSize : 20;
  const type = String(container.type);
  const inner = innerSize(type, container.width ?? 0, container.height ?? 0);
  const maxChars = Math.max(1, Math.floor(inner.width / (fontSize * CHAR_WIDTH)));
  const wrapped = wrapText(text, maxChars);
  const size = measureText(wrapped, fontSize);
  label.text = wrapped;
  label.originalText = text;
  label.width = size.width;
  label.height = size.height;

  let grew = false;
  if (size.height > inner.height) {
    const needed = size.height + BOUND_TEXT_PADDING * 2;
    container.height = Math.ceil(
      type === "ellipse"
        ? needed * Math.SQRT2
        : type === "diamond"
          ? needed * 2
          : needed,
    );
    grew = true;
  }
  centreLabelOn(
    label,
    (container.x ?? 0) + (container.width ?? 0) / 2,
    (container.y ?? 0) + (container.height ?? 0) / 2,
  );
  return grew;
};

export const createArrowElement = (
  x: number,
  y: number,
  points: [number, number][],
  arrowType: "arrow" | "line",
): ExcalidrawElement => {
  const xs = points.map((p) => p[0]);
  const ys = points.map((p) => p[1]);
  const width = Math.max(...xs) - Math.min(...xs);
  const height = Math.max(...ys) - Math.min(...ys);
  const el = baseElement(arrowType, x, y, width, height);
  el.points = points;
  el.lastCommittedPoint = null;
  el.startBinding = null;
  el.endBinding = null;
  el.startArrowhead = null;
  el.endArrowhead = arrowType === "arrow" ? "arrow" : null;
  el.elbowed = false;
  return el;
};

// Bump an element's mutation metadata so collaborators/reconciliation treat it
// as newer than any copy they already hold.
export const touchElement = (el: ExcalidrawElement): void => {
  el.version = (typeof el.version === "number" ? el.version : 0) + 1;
  el.versionNonce = genNonce();
  el.updated = Date.now();
};

// Append a bound-element reference (dedup by id) to an element's boundElements.
export const addBoundElement = (
  el: ExcalidrawElement,
  ref: { id: string; type: string },
): void => {
  const existing = Array.isArray(el.boundElements) ? el.boundElements : [];
  if (existing.some((b: any) => b?.id === ref.id)) return;
  el.boundElements = [...existing, ref];
};

export const removeBoundElement = (el: ExcalidrawElement, id: string): void => {
  if (!Array.isArray(el.boundElements)) return;
  el.boundElements = el.boundElements.filter((b: any) => b?.id !== id);
};

export const centerOf = (
  el: ExcalidrawElement,
): { cx: number; cy: number } => ({
  cx: (el.x ?? 0) + (el.width ?? 0) / 2,
  cy: (el.y ?? 0) + (el.height ?? 0) / 2,
});

/**
 * Place an already-measured text element so its centre lands on (cx, cy).
 * Text x/y is the top-left corner, so passing the centre straight to
 * createTextElement leaves the label hanging off to the bottom right.
 */
export const centreLabelOn = (
  el: ExcalidrawElement,
  cx: number,
  cy: number,
): void => {
  el.x = Math.round(cx - (el.width ?? 0) / 2);
  el.y = Math.round(cy - (el.height ?? 0) / 2);
};

/**
 * Apply a whitelisted style patch in place. Returns an OpError (without
 * opIndex) for the first unknown key so the caller can attach the index.
 */
/** The whitelist check on its own, for callers that validate before they build. */
export const validateStylePatch = (
  style: Record<string, unknown>,
): Omit<OpError, "opIndex"> | null => {
  const allowed = new Set<string>(STYLE_KEYS);
  for (const key of Object.keys(style)) {
    if (!allowed.has(key)) {
      return {
        code: "INVALID_STYLE_KEY",
        message: `Unknown style key "${key}"`,
      };
    }
  }
  return null;
};

export const applyStylePatch = (
  el: ExcalidrawElement,
  style: Record<string, unknown>,
): Omit<OpError, "opIndex"> | null => {
  const invalid = validateStylePatch(style);
  if (invalid) return invalid;
  for (const key of Object.keys(style)) {
    el[key] = style[key];
  }
  return null;
};
