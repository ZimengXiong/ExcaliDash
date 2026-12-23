/**
 * Default style for new shapes: a board default (stored in the drawing's
 * appState) or a personal default (a user preference), mapped onto
 * Excalidraw's `currentItem*` appState when a board opens. Kept free of
 * `@excalidraw/excalidraw` imports so Settings and unit tests don't load the
 * editor bundle; the option values below are copied from Excalidraw 0.18.
 */

export type DefaultElementStyle = {
  strokeColor?: string;
  backgroundColor?: string;
  fillStyle?: "hachure" | "cross-hatch" | "solid" | "zigzag";
  strokeWidth?: number;
  strokeStyle?: "solid" | "dashed" | "dotted";
  roughness?: number;
  roundness?: "sharp" | "round";
  fontFamily?: number;
  fontSize?: number;
};

export const BOARD_DEFAULT_STYLE_KEY = "defaultElementStyle";

// Excalidraw's DEFAULT_ELEMENT_STROKE_PICKS / DEFAULT_ELEMENT_BACKGROUND_PICKS
// (open-color shade 8 / shade 2).
export const STROKE_COLOR_PICKS = [
  "#1e1e1e",
  "#e03131",
  "#2f9e44",
  "#1971c2",
  "#f08c00",
] as const;
export const BACKGROUND_COLOR_PICKS = [
  "transparent",
  "#ffc9c9",
  "#b2f2bb",
  "#a5d8ff",
  "#ffec99",
] as const;

// The style panel's choices, in its order and with its labels.
export const FILL_STYLE_OPTIONS = [
  { value: "hachure", labelKey: "settings.defaultStyle.hachure" },
  { value: "cross-hatch", labelKey: "settings.defaultStyle.crossHatch" },
  { value: "solid", labelKey: "settings.defaultStyle.fillSolid" },
] as const;
export const STROKE_WIDTH_OPTIONS = [
  { value: 1, labelKey: "settings.defaultStyle.thin" },
  { value: 2, labelKey: "settings.defaultStyle.bold" },
  { value: 4, labelKey: "settings.defaultStyle.extraBold" },
] as const;
export const STROKE_STYLE_OPTIONS = [
  { value: "solid", labelKey: "settings.defaultStyle.strokeSolid" },
  { value: "dashed", labelKey: "settings.defaultStyle.dashed" },
  { value: "dotted", labelKey: "settings.defaultStyle.dotted" },
] as const;
export const ROUGHNESS_OPTIONS = [
  { value: 0, labelKey: "settings.defaultStyle.architect" },
  { value: 1, labelKey: "settings.defaultStyle.artist" },
  { value: 2, labelKey: "settings.defaultStyle.cartoonist" },
] as const;
export const ROUNDNESS_OPTIONS = [
  { value: "sharp", labelKey: "settings.defaultStyle.sharp" },
  { value: "round", labelKey: "settings.defaultStyle.round" },
] as const;
// FONT_FAMILY.Excalifont / Nunito / "Comic Shanns".
export const FONT_FAMILY_OPTIONS = [
  { value: 5, labelKey: "settings.defaultStyle.handDrawn" },
  { value: 6, labelKey: "settings.defaultStyle.normal" },
  { value: 8, labelKey: "settings.defaultStyle.code" },
] as const;
export const FONT_SIZE_OPTIONS = [
  { value: 16, label: "S" },
  { value: 20, label: "M" },
  { value: 28, label: "L" },
  { value: 36, label: "XL" },
] as const;

// Same rules as the backend's defaultElementStyleSchema, so a captured style
// never turns an ordinary save into a 400.
const COLOR_PATTERN =
  /^(#([0-9a-f]{3}|[0-9a-f]{4}|[0-9a-f]{6}|[0-9a-f]{8})|[a-z]{3,30}|(rgba?|hsla?)\([0-9a-z.,%\s/+-]{1,48}\))$/i;
const isColor = (value: unknown): value is string =>
  typeof value === "string" && value.length <= 64 && COLOR_PATTERN.test(value);
const isNumberIn = (value: unknown, min: number, max: number) =>
  typeof value === "number" &&
  Number.isFinite(value) &&
  value >= min &&
  value <= max;

const FIELD_CHECKS: {
  [K in keyof Required<DefaultElementStyle>]: (value: unknown) => boolean;
} = {
  strokeColor: isColor,
  backgroundColor: isColor,
  fillStyle: (value) =>
    value === "hachure" ||
    value === "cross-hatch" ||
    value === "solid" ||
    value === "zigzag",
  strokeWidth: (value) => isNumberIn(value, Number.MIN_VALUE, 50),
  strokeStyle: (value) =>
    value === "solid" || value === "dashed" || value === "dotted",
  roughness: (value) => Number.isInteger(value) && isNumberIn(value, 0, 2),
  roundness: (value) => value === "sharp" || value === "round",
  fontFamily: (value) => Number.isInteger(value) && isNumberIn(value, 1, 1000),
  fontSize: (value) => isNumberIn(value, 1, 500),
};

const STYLE_FIELDS = Object.keys(FIELD_CHECKS) as (keyof DefaultElementStyle)[];

/** Valid fields of `value`, or null when none are valid. */
export const normalizeDefaultElementStyle = (
  value: unknown,
): DefaultElementStyle | null => {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const source = value as Record<string, unknown>;
  const style: Record<string, unknown> = {};
  for (const field of STYLE_FIELDS) {
    if (FIELD_CHECKS[field](source[field])) style[field] = source[field];
  }
  return Object.keys(style).length > 0 ? (style as DefaultElementStyle) : null;
};

const CURRENT_ITEM_KEYS: Record<keyof DefaultElementStyle, string> = {
  strokeColor: "currentItemStrokeColor",
  backgroundColor: "currentItemBackgroundColor",
  fillStyle: "currentItemFillStyle",
  strokeWidth: "currentItemStrokeWidth",
  strokeStyle: "currentItemStrokeStyle",
  roughness: "currentItemRoughness",
  roundness: "currentItemRoundness",
  fontFamily: "currentItemFontFamily",
  fontSize: "currentItemFontSize",
};

/** The style currently picked in Excalidraw's style panel. */
export const captureDefaultElementStyle = (
  appState: Record<string, unknown> | null | undefined,
): DefaultElementStyle | null => {
  if (!appState) return null;
  const captured: Record<string, unknown> = {};
  for (const field of STYLE_FIELDS) {
    captured[field] = appState[CURRENT_ITEM_KEYS[field]];
  }
  return normalizeDefaultElementStyle(captured);
};

/** Excalidraw appState that makes new shapes start with `style`. */
export const toCurrentItemAppState = (
  style: DefaultElementStyle | null | undefined,
): Record<string, unknown> => {
  const appState: Record<string, unknown> = {};
  const valid = normalizeDefaultElementStyle(style);
  if (!valid) return appState;
  for (const field of STYLE_FIELDS) {
    if (valid[field] !== undefined)
      appState[CURRENT_ITEM_KEYS[field]] = valid[field];
  }
  return appState;
};

/**
 * Board default, else personal default, else none. The board default replaces
 * the personal one as a whole: a board set to "architect, blue" should look
 * the same for everyone who opens it, whatever their own fields are.
 */
export const resolveDefaultElementStyle = (
  boardAppState: Record<string, unknown> | null | undefined,
  personalStyle: unknown,
): {
  source: "board" | "personal" | "none";
  style: DefaultElementStyle | null;
} => {
  const board = normalizeDefaultElementStyle(
    boardAppState?.[BOARD_DEFAULT_STYLE_KEY],
  );
  if (board) return { source: "board", style: board };
  const personal = normalizeDefaultElementStyle(personalStyle);
  if (personal) return { source: "personal", style: personal };
  return { source: "none", style: null };
};
