import { describe, expect, it } from "vitest";
import {
  PANEL_WIDTH_DEFAULT,
  PANEL_WIDTH_MIN,
  clampPanelWidth,
} from "../src/pages/editor/slides/usePanelWidth";

describe("slides panel width", () => {
  it("keeps widths inside the minimum and 85% of the viewport", () => {
    expect(clampPanelWidth(500, 1920)).toBe(500);
    expect(clampPanelWidth(100, 1920)).toBe(PANEL_WIDTH_MIN);
    expect(clampPanelWidth(1800, 1920)).toBe(1000);
    expect(clampPanelWidth(900, 800)).toBe(680);
  });

  it("never goes below the minimum on narrow screens", () => {
    expect(clampPanelWidth(500, 320)).toBe(PANEL_WIDTH_MIN);
  });

  it("falls back to the default for invalid input", () => {
    expect(clampPanelWidth(Number.NaN, 1920)).toBe(PANEL_WIDTH_DEFAULT);
  });
});
