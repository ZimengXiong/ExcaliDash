import { describe, expect, it } from "vitest";
import {
  elapsedMs,
  formatDuration,
  pauseTimer,
  resumeTimer,
  startTimer,
} from "../src/pages/editor/slides/presenterTimer";
import { pickAudienceScreen } from "../src/pages/editor/slides/screens";

describe("presenter timer", () => {
  it("counts, pauses and resumes", () => {
    let timer = startTimer(1_000);
    expect(elapsedMs(timer, 61_000)).toBe(60_000);
    timer = pauseTimer(timer, 61_000);
    expect(elapsedMs(timer, 121_000)).toBe(60_000); // frozen while paused
    expect(pauseTimer(timer, 130_000)).toBe(timer); // pausing twice is a no-op
    timer = resumeTimer(timer, 121_000);
    expect(elapsedMs(timer, 131_000)).toBe(70_000);
    expect(resumeTimer(timer, 140_000)).toBe(timer); // not paused: no-op
  });

  it("never goes negative", () => {
    expect(elapsedMs(startTimer(5_000), 1_000)).toBe(0);
  });

  it("formats durations", () => {
    expect(formatDuration(0)).toBe("0:00");
    expect(formatDuration(7_900)).toBe("0:07");
    expect(formatDuration(247_000)).toBe("4:07");
    expect(formatDuration(3_723_000)).toBe("1:02:03");
    expect(formatDuration(-5)).toBe("0:00");
  });
});

describe("audience screen", () => {
  const laptop = {
    availLeft: 0,
    availTop: 0,
    availWidth: 1920,
    availHeight: 1080,
    isInternal: true,
  };
  const projector = {
    availLeft: 1920,
    availTop: 0,
    availWidth: 1920,
    availHeight: 1080,
    isInternal: false,
  };
  const secondPanel = {
    availLeft: -1920,
    availTop: 0,
    availWidth: 1920,
    availHeight: 1080,
    isInternal: true,
  };

  it("prefers an external screen other than the presenter's", () => {
    expect(pickAudienceScreen([laptop, secondPanel, projector], laptop)).toBe(
      projector,
    );
  });

  it("falls back to any other screen", () => {
    expect(pickAudienceScreen([laptop, secondPanel], laptop)).toBe(secondPanel);
  });

  it("returns null with a single screen", () => {
    expect(pickAudienceScreen([laptop], laptop)).toBeNull();
  });

  it("does not pick the presenter's own screen when it is the external one", () => {
    expect(pickAudienceScreen([laptop, projector], projector)).toBe(laptop);
  });
});
