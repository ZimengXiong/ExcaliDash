/**
 * Slide model: a slide is a non-deleted Excalidraw frame. Slide data lives on
 * the frame itself as `frame.customData.slide = { order, hidden, notes }` so it
 * survives saves, snapshots, collaboration and `.excalidraw` export without any
 * backend change (element customData passes backend validation, appState keys
 * are whitelisted).
 *
 * Pure module: no Excalidraw runtime import, safe for node-environment tests.
 */

export type SlideMeta = {
  /** Position in the deck. Frames without a valid order are appended by position. */
  order?: number;
  /** Excluded from presenting and export, still listed in the panel. */
  hidden?: boolean;
  /** Speaker notes (plain text). */
  notes?: string;
};

/** Minimal frame shape the model needs; real Excalidraw elements satisfy it. */
export type FrameLike = {
  id: string;
  type: string;
  x: number;
  y: number;
  width: number;
  height: number;
  name?: string | null;
  isDeleted?: boolean;
  customData?: Record<string, unknown> | null;
};

export type Slide<F extends FrameLike = FrameLike> = {
  frame: F;
  frameId: string;
  /** 0-based position in the full ordered list (hidden slides included). */
  index: number;
  hidden: boolean;
  notes: string;
  /** True when the frame carries an explicit valid order. */
  hasExplicitOrder: boolean;
};

export const SLIDE_CUSTOM_DATA_KEY = "slide";

export const isSlideFrame = (element: unknown): element is FrameLike => {
  const candidate = element as FrameLike | null | undefined;
  return (
    !!candidate &&
    candidate.type === "frame" &&
    !candidate.isDeleted &&
    typeof candidate.id === "string" &&
    Number.isFinite(candidate.x) &&
    Number.isFinite(candidate.y)
  );
};

/** Reads and sanitises `customData.slide`; malformed values are ignored. */
export const getSlideMeta = (frame: FrameLike): SlideMeta => {
  const raw = frame.customData?.[SLIDE_CUSTOM_DATA_KEY];
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return {};
  const source = raw as Record<string, unknown>;
  const meta: SlideMeta = {};
  if (typeof source.order === "number" && Number.isFinite(source.order)) {
    meta.order = source.order;
  }
  if (typeof source.hidden === "boolean") meta.hidden = source.hidden;
  if (typeof source.notes === "string") meta.notes = source.notes;
  return meta;
};

/**
 * Returns the frame's new customData with `slide` merged with `patch`.
 * Other customData keys are preserved. Keys set to `undefined` are removed.
 */
export const withSlideMeta = (
  frame: FrameLike,
  patch: Partial<SlideMeta>,
): Record<string, unknown> => {
  const merged: Record<string, unknown> = { ...getSlideMeta(frame), ...patch };
  for (const key of Object.keys(merged)) {
    if (merged[key] === undefined) delete merged[key];
  }
  return { ...(frame.customData ?? {}), [SLIDE_CUSTOM_DATA_KEY]: merged };
};

/**
 * Orders frames by reading position: rows top-to-bottom, then left-to-right
 * within a row. A frame joins the current row when its top edge is above the
 * vertical midpoint of the row's first frame, so frames laid out side by side
 * with slightly different y values still read as one row.
 */
export const sortFramesByPosition = <F extends FrameLike>(
  frames: readonly F[],
): F[] => {
  const byTop = [...frames].sort(
    (a, b) => a.y - b.y || a.x - b.x || compareIds(a, b),
  );
  const rows: F[][] = [];
  let rowMidline = Number.NEGATIVE_INFINITY;
  for (const frame of byTop) {
    const current = rows[rows.length - 1];
    if (current && frame.y < rowMidline) {
      current.push(frame);
    } else {
      rows.push([frame]);
      rowMidline = frame.y + Math.max(0, frame.height) / 2;
    }
  }
  return rows.flatMap((row) =>
    row.sort((a, b) => a.x - b.x || a.y - b.y || compareIds(a, b)),
  );
};

const compareIds = (a: FrameLike, b: FrameLike) =>
  a.id < b.id ? -1 : a.id > b.id ? 1 : 0;

/**
 * Derives the ordered slide list: frames with an explicit order first (by
 * order, ties by position), then frames without one in reading order.
 */
export const getSlides = <F extends FrameLike>(
  elements: readonly unknown[],
): Slide<F>[] => {
  const frames = elements.filter(isSlideFrame) as F[];
  const positional = sortFramesByPosition(frames);
  const rank = new Map(positional.map((frame, i) => [frame.id, i]));
  const ordered: F[] = [];
  const unordered: F[] = [];
  for (const frame of positional) {
    if (getSlideMeta(frame).order !== undefined) ordered.push(frame);
    else unordered.push(frame);
  }
  ordered.sort(
    (a, b) =>
      (getSlideMeta(a).order as number) - (getSlideMeta(b).order as number) ||
      (rank.get(a.id) as number) - (rank.get(b.id) as number),
  );
  return [...ordered, ...unordered].map((frame, index) => {
    const meta = getSlideMeta(frame);
    return {
      frame,
      frameId: frame.id,
      index,
      hidden: meta.hidden === true,
      notes: meta.notes ?? "",
      hasExplicitOrder: meta.order !== undefined,
    };
  });
};

/** Slides that are presented and exported. */
export const getVisibleSlides = <F extends FrameLike>(
  slides: readonly Slide<F>[],
): Slide<F>[] => slides.filter((slide) => !slide.hidden);

/** Moves one id within a list; out-of-range indexes return a copy unchanged. */
export const moveItem = <T>(list: readonly T[], from: number, to: number) => {
  const next = [...list];
  if (
    from === to ||
    from < 0 ||
    to < 0 ||
    from >= next.length ||
    to >= next.length
  ) {
    return next;
  }
  const [item] = next.splice(from, 1);
  next.splice(to, 0, item);
  return next;
};

/**
 * Computes the customData each frame needs so that the deck follows
 * `orderedIds` (order = index). Only frames whose stored order differs are
 * returned, so applying the result is a single minimal scene update. Every
 * listed frame gets an explicit order, which freezes previously derived
 * positions once the user reorders.
 */
export const computeOrderPatches = (
  elements: readonly unknown[],
  orderedIds: readonly string[],
): Map<string, Record<string, unknown>> => {
  const frames = new Map(
    elements.filter(isSlideFrame).map((frame) => [frame.id, frame]),
  );
  const patches = new Map<string, Record<string, unknown>>();
  orderedIds.forEach((id, order) => {
    const frame = frames.get(id);
    if (!frame || getSlideMeta(frame).order === order) return;
    patches.set(id, withSlideMeta(frame, { order }));
  });
  return patches;
};

export const DECK_RATIO_16_9 = 16 / 9;

/**
 * True when a frame's ratio (width/height) differs from the deck ratio by more
 * than `tolerance` (relative), i.e. it will show large bars when fitted.
 */
export const isFarFromRatio = (
  frame: Pick<FrameLike, "width" | "height">,
  deckRatio: number = DECK_RATIO_16_9,
  tolerance = 0.2,
) => {
  if (!(frame.width > 0 && frame.height > 0)) return true;
  const ratio = frame.width / frame.height;
  return Math.abs(ratio - deckRatio) / deckRatio > tolerance;
};

/** Minimal element shape for frame-content checks. */
export type ElementLike = {
  id: string;
  type: string;
  x: number;
  y: number;
  width: number;
  height: number;
  angle?: number;
  frameId?: string | null;
  containerId?: string | null;
  isDeleted?: boolean;
  points?: readonly (readonly [number, number])[];
};

/**
 * Cheap axis-aligned bounds that never under-estimate: linear elements use
 * their points, rotated elements their circumscribed square.
 */
export const getApproxBounds = (
  element: ElementLike,
): [number, number, number, number] => {
  let x1 = element.x;
  let y1 = element.y;
  let x2 = element.x + Math.max(0, element.width);
  let y2 = element.y + Math.max(0, element.height);
  if (element.points && element.points.length > 0) {
    const xs = element.points.map((point) => point[0]);
    const ys = element.points.map((point) => point[1]);
    x1 = element.x + Math.min(...xs);
    y1 = element.y + Math.min(...ys);
    x2 = element.x + Math.max(...xs);
    y2 = element.y + Math.max(...ys);
  }
  if (element.angle) {
    const cx = (x1 + x2) / 2;
    const cy = (y1 + y2) / 2;
    const r = Math.hypot(x2 - x1, y2 - y1) / 2;
    return [cx - r, cy - r, cx + r, cy + r];
  }
  return [x1, y1, x2, y2];
};

type Rect = Pick<FrameLike, "x" | "y" | "width" | "height">;

/**
 * The areas of `frame` shared with frames nested in it or around it, by frame
 * id. An element belongs to one frame at most, so with an overview frame and a
 * detail frame inside it, one of them shows content owned by the other.
 *
 * Nested means more than half of the smaller frame is inside the larger one:
 * a detail frame may stick out a little, while neighbours that happen to
 * overlap at the edge stay separate slides.
 */
export const getNestedFrameAreas = (
  elements: readonly (Rect & { id: string; type: string })[],
  frame: Rect & { id: string },
): Map<string, Rect> => {
  const areas = new Map<string, Rect>();
  for (const other of elements) {
    if (other.type !== "frame" && other.type !== "magicframe") continue;
    if (other.id === frame.id) continue;
    const x = Math.max(frame.x, other.x);
    const y = Math.max(frame.y, other.y);
    const width = Math.min(frame.x + frame.width, other.x + other.width) - x;
    const height = Math.min(frame.y + frame.height, other.y + other.height) - y;
    if (width <= 0 || height <= 0) continue;
    const smaller = Math.min(
      frame.width * frame.height,
      other.width * other.height,
    );
    if (width * height > smaller / 2) {
      areas.set(other.id, { x, y, width, height });
    }
  }
  return areas;
};

/**
 * Elements that may appear in a frame's export: its children, plus elements
 * overlapping it that belong to no frame or to a nested one. Errs on including
 * too much; used to decide when a thumbnail must be re-rendered, while the
 * export itself uses Excalidraw's exact test.
 */
export const getFrameContent = <E extends ElementLike>(
  elements: readonly E[],
  frame: FrameLike,
): E[] => {
  const nestedAreas = getNestedFrameAreas(
    elements.filter((element) => element && !element.isDeleted),
    frame,
  );
  const included = new Set<string>();
  for (const element of elements) {
    if (!element || element.isDeleted || element.id === frame.id) continue;
    if (element.frameId === frame.id) {
      included.add(element.id);
      continue;
    }
    const area = element.frameId ? nestedAreas.get(element.frameId) : frame;
    if (!area) continue;
    const [x1, y1, x2, y2] = getApproxBounds(element);
    if (
      x1 <= area.x + area.width &&
      x2 >= area.x &&
      y1 <= area.y + area.height &&
      y2 >= area.y
    ) {
      included.add(element.id);
    }
  }
  // Labels follow their container (their own x/y may be stale).
  for (const element of elements) {
    if (
      element &&
      !element.isDeleted &&
      element.containerId &&
      included.has(element.containerId)
    ) {
      included.add(element.id);
    }
  }
  return elements.filter((element) => element && included.has(element.id));
};

/**
 * Approximate centre of an arrow's label in scene coordinates: the middle
 * point for an odd number of points, else the middle of the middle segment
 * (Excalidraw's rule for straight arrows; curved ones are close enough for
 * deciding which slide a label belongs to). Null for degenerate arrows.
 */
export const getArrowLabelCenter = (
  arrow: Pick<ElementLike, "x" | "y" | "points">,
): [number, number] | null => {
  const points = arrow.points;
  if (!points || points.length < 2) return null;
  if (points.length % 2 === 1) {
    const middle = points[Math.floor(points.length / 2)];
    return [arrow.x + middle[0], arrow.y + middle[1]];
  }
  const a = points[points.length / 2 - 1];
  const b = points[points.length / 2];
  return [arrow.x + (a[0] + b[0]) / 2, arrow.y + (a[1] + b[1]) / 2];
};
