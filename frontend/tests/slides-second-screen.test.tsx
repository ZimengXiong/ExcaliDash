import { afterEach, describe, expect, it, vi } from "vitest";
import {
  detectScreenSetup,
  hasSecondScreen,
} from "../src/pages/editor/slides/secondScreen";

describe("second screen detection", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("reads screen.isExtended from a given screen", () => {
    expect(detectScreenSetup({ isExtended: true })).toBe("extended");
    expect(detectScreenSetup({ isExtended: false })).toBe("single");
    expect(detectScreenSetup({})).toBe("unknown");
    expect(detectScreenSetup(undefined)).toBe("unknown");
    expect(detectScreenSetup(null)).toBe("unknown");
    expect(detectScreenSetup({ isExtended: "yes" })).toBe("unknown");
  });

  it("isExtended true (Chromium, two screens): second screen", () => {
    vi.stubGlobal("window", { screen: { isExtended: true } });
    expect(detectScreenSetup()).toBe("extended");
    expect(hasSecondScreen()).toBe(true);
  });

  it("isExtended false (Chromium, one screen): no second screen", () => {
    vi.stubGlobal("window", { screen: { isExtended: false } });
    expect(detectScreenSetup()).toBe("single");
    expect(hasSecondScreen()).toBe(false);
  });

  it("isExtended undefined (Firefox/Safari): treated as no second screen", () => {
    vi.stubGlobal("window", { screen: { width: 1920, height: 1080 } });
    expect(detectScreenSetup()).toBe("unknown");
    expect(hasSecondScreen()).toBe(false);
  });

  it("no window at all (server, tests): no second screen", () => {
    vi.stubGlobal("window", undefined);
    expect(detectScreenSetup()).toBe("unknown");
    expect(hasSecondScreen()).toBe(false);
  });
});
