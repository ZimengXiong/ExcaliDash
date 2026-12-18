/**
 * Viewport maths for focusing a frame in the part of the canvas that is not
 * covered by the Slides panel or Excalidraw's toolbars. Pure, unit-tested.
 *
 * Excalidraw maps scene to viewport as: viewportX = (sceneX + scrollX) * zoom.
 */

export type Insets = {
  top: number;
  right: number;
  bottom: number;
  left: number;
};

export type ViewportTarget = { zoom: number; scrollX: number; scrollY: number };

export const MIN_ZOOM = 0.1;
export const MAX_ZOOM = 30;

/** Room for Excalidraw's top toolbar, bottom zoom/undo bar and side margins. */
export const DEFAULT_FOCUS_INSETS: Insets = {
  top: 80,
  right: 24,
  bottom: 64,
  left: 24,
};

export const fitBoundsInViewport = (
  bounds: { x: number; y: number; width: number; height: number },
  viewport: { width: number; height: number },
  insets: Insets,
): ViewportTarget => {
  const visibleWidth = Math.max(
    100,
    viewport.width - insets.left - insets.right,
  );
  const visibleHeight = Math.max(
    100,
    viewport.height - insets.top - insets.bottom,
  );
  const zoom = Math.min(
    MAX_ZOOM,
    Math.max(
      MIN_ZOOM,
      Math.min(
        visibleWidth / Math.max(1, bounds.width),
        visibleHeight / Math.max(1, bounds.height),
      ),
    ),
  );
  const centerX = bounds.x + bounds.width / 2;
  const centerY = bounds.y + bounds.height / 2;
  const targetX = insets.left + visibleWidth / 2;
  const targetY = insets.top + visibleHeight / 2;
  return {
    zoom,
    scrollX: targetX / zoom - centerX,
    scrollY: targetY / zoom - centerY,
  };
};

/**
 * Intermediate viewport at progress t (0..1) between two targets. Moves the
 * visible scene centre linearly and the zoom geometrically, which looks like
 * a steady fly-to instead of a lurch.
 */
export const interpolateViewport = (
  from: ViewportTarget,
  to: ViewportTarget,
  viewport: { width: number; height: number },
  t: number,
): ViewportTarget => {
  const p = Math.min(1, Math.max(0, t));
  const centerOf = (v: ViewportTarget) => ({
    x: viewport.width / 2 / v.zoom - v.scrollX,
    y: viewport.height / 2 / v.zoom - v.scrollY,
  });
  const a = centerOf(from);
  const b = centerOf(to);
  const zoom = from.zoom * Math.pow(to.zoom / from.zoom, p);
  const cx = a.x + (b.x - a.x) * p;
  const cy = a.y + (b.y - a.y) * p;
  return {
    zoom,
    scrollX: viewport.width / 2 / zoom - cx,
    scrollY: viewport.height / 2 / zoom - cy,
  };
};
