import { describe, expect, it } from "vitest";
import {
  MAX_ZOOM,
  fitBoundsInViewport,
  interpolateViewport,
} from "../src/pages/editor/slides/viewport";

const toViewport = (
  sceneX: number,
  sceneY: number,
  v: { zoom: number; scrollX: number; scrollY: number },
) => ({ x: (sceneX + v.scrollX) * v.zoom, y: (sceneY + v.scrollY) * v.zoom });

describe("fitBoundsInViewport", () => {
  const viewport = { width: 1600, height: 900 };
  const insets = { top: 80, right: 24 + 440, bottom: 64, left: 24 };

  it("keeps the whole frame inside the area left of the panel", () => {
    const frame = { x: 500, y: -200, width: 1600, height: 900 };
    const v = fitBoundsInViewport(frame, viewport, insets);
    const topLeft = toViewport(frame.x, frame.y, v);
    const bottomRight = toViewport(
      frame.x + frame.width,
      frame.y + frame.height,
      v,
    );
    expect(topLeft.x).toBeGreaterThanOrEqual(insets.left - 0.001);
    expect(topLeft.y).toBeGreaterThanOrEqual(insets.top - 0.001);
    expect(bottomRight.x).toBeLessThanOrEqual(
      viewport.width - insets.right + 0.001,
    );
    expect(bottomRight.y).toBeLessThanOrEqual(
      viewport.height - insets.bottom + 0.001,
    );
    // width is the limiting side here, so the frame spans it exactly
    expect(bottomRight.x - topLeft.x).toBeCloseTo(
      viewport.width - insets.left - insets.right,
    );
  });

  it("centres the frame in the visible area", () => {
    const frame = { x: 0, y: 0, width: 100, height: 400 };
    const v = fitBoundsInViewport(frame, viewport, insets);
    const center = toViewport(50, 200, v);
    expect(center.x).toBeCloseTo(
      (insets.left + viewport.width - insets.right) / 2,
    );
    expect(center.y).toBeCloseTo(
      (insets.top + viewport.height - insets.bottom) / 2,
    );
  });

  it("clamps the zoom for tiny frames", () => {
    const v = fitBoundsInViewport(
      { x: 0, y: 0, width: 1, height: 1 },
      viewport,
      insets,
    );
    expect(v.zoom).toBe(MAX_ZOOM);
  });
});

describe("interpolateViewport", () => {
  it("starts at the origin view and ends at the target", () => {
    const viewport = { width: 1000, height: 800 };
    const from = { zoom: 1, scrollX: 0, scrollY: 0 };
    const to = { zoom: 2, scrollX: -300, scrollY: 50 };
    const start = interpolateViewport(from, to, viewport, 0);
    const end = interpolateViewport(from, to, viewport, 1);
    expect(start.zoom).toBeCloseTo(1);
    expect(start.scrollX).toBeCloseTo(0);
    expect(end.zoom).toBeCloseTo(2);
    expect(end.scrollX).toBeCloseTo(-300);
    expect(end.scrollY).toBeCloseTo(50);
    expect(interpolateViewport(from, to, viewport, 0.5).zoom).toBeCloseTo(
      Math.SQRT2,
    );
  });
});
