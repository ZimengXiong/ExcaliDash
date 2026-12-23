import { getApproxBounds, type ElementLike } from "./slideModel";

export const SLIDE_SIZE = { width: 960, height: 540 };
const SLIDE_GAP = 100;

export type Rect = { x: number; y: number; width: number; height: number };

export const findFreeSpot = (
  elements: readonly ElementLike[],
  rect: Rect,
): { x: number; y: number } => {
  const boxes = elements
    .filter((element) => !element.isDeleted)
    .map(getApproxBounds)
    .filter(
      ([, y1, , y2]) =>
        y1 < rect.y + rect.height + SLIDE_GAP && y2 > rect.y - SLIDE_GAP,
    )
    .sort((a, b) => a[0] - b[0]);
  let x = rect.x;
  for (const [x1, , x2] of boxes) {
    if (x1 < x + rect.width + SLIDE_GAP && x2 > x - SLIDE_GAP) {
      x = x2 + SLIDE_GAP;
    }
  }
  return { x, y: rect.y };
};

export const insertAfter = (
  ids: readonly string[],
  id: string,
  afterId: string | null,
): string[] => {
  const position = afterId === null ? -1 : ids.indexOf(afterId);
  const at = position < 0 ? ids.length : position + 1;
  return [...ids.slice(0, at), id, ...ids.slice(at)];
};

type Binding = { elementId: string } | null | undefined;

type DeletableElement = ElementLike & {
  startBinding?: Binding;
  endBinding?: Binding;
  boundElements?: readonly { id: string }[] | null;
};

export const getSlideDeletePatches = (
  elements: readonly DeletableElement[],
  frameId: string,
): Map<string, Record<string, unknown>> => {
  const live = elements.filter((element) => !element.isDeleted);
  const removed = new Set([frameId]);
  for (const element of live) {
    if (element.frameId === frameId) removed.add(element.id);
  }
  for (const element of live) {
    if (element.containerId && removed.has(element.containerId)) {
      removed.add(element.id);
    }
  }
  const patches = new Map<string, Record<string, unknown>>();
  for (const element of live) {
    if (removed.has(element.id)) {
      patches.set(element.id, { isDeleted: true });
      continue;
    }
    const patch: Record<string, unknown> = {};
    if (element.startBinding && removed.has(element.startBinding.elementId)) {
      patch.startBinding = null;
    }
    if (element.endBinding && removed.has(element.endBinding.elementId)) {
      patch.endBinding = null;
    }
    if (element.boundElements?.some((bound) => removed.has(bound.id))) {
      patch.boundElements = element.boundElements.filter(
        (bound) => !removed.has(bound.id),
      );
    }
    if (Object.keys(patch).length > 0) patches.set(element.id, patch);
  }
  return patches;
};
