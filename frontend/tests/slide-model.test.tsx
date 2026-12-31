import { describe, expect, it } from "vitest";
import {
  computeOrderPatches,
  getArrowLabelCenter,
  getApproxBounds,
  getFrameContent,
  getSlideMeta,
  getSlides,
  getVisibleSlides,
  isFarFromRatio,
  moveItem,
  sortFramesByPosition,
  withSlideMeta,
  type FrameLike,
} from "../src/pages/editor/slides/slideModel";

const frame = (
  id: string,
  x: number,
  y: number,
  slide?: unknown,
  extra: Partial<FrameLike> = {},
): FrameLike => ({
  id,
  type: "frame",
  x,
  y,
  width: 160,
  height: 90,
  ...(slide === undefined ? {} : { customData: { slide } }),
  ...extra,
});

const ids = (list: readonly { frameId?: string; id?: string }[]) =>
  list.map((item) => item.frameId ?? item.id);

describe("slide meta", () => {
  it("reads valid fields and drops malformed ones", () => {
    expect(
      getSlideMeta(frame("a", 0, 0, { order: 2, hidden: true, notes: "hi" })),
    ).toEqual({ order: 2, hidden: true, notes: "hi" });
    expect(
      getSlideMeta(frame("a", 0, 0, { order: "2", hidden: "yes", notes: 5 })),
    ).toEqual({});
    expect(getSlideMeta(frame("a", 0, 0, { order: Number.NaN }))).toEqual({});
    expect(getSlideMeta(frame("a", 0, 0, [1, 2]))).toEqual({});
    expect(getSlideMeta(frame("a", 0, 0))).toEqual({});
  });

  it("merges a patch and keeps other customData keys", () => {
    const f = frame("a", 0, 0, undefined, {
      customData: { other: 1, slide: { notes: "n", order: 1 } },
    });
    expect(withSlideMeta(f, { hidden: true })).toEqual({
      other: 1,
      slide: { notes: "n", order: 1, hidden: true },
    });
    expect(withSlideMeta(f, { order: undefined })).toEqual({
      other: 1,
      slide: { notes: "n" },
    });
    // the input frame is not mutated
    expect(f.customData).toEqual({ other: 1, slide: { notes: "n", order: 1 } });
  });
});

describe("positional order", () => {
  it("reads rows top-to-bottom, then left-to-right", () => {
    const frames = [
      frame("row2-right", 400, 300),
      frame("row1-right", 400, -10),
      frame("row1-left", 0, 20),
      frame("row2-left", 0, 310),
    ];
    expect(ids(sortFramesByPosition(frames))).toEqual([
      "row1-left",
      "row1-right",
      "row2-left",
      "row2-right",
    ]);
  });

  it("puts a frame starting below the row midline on the next row", () => {
    const frames = [frame("b", 0, 60), frame("a", 500, 0)];
    expect(ids(sortFramesByPosition(frames))).toEqual(["a", "b"]);
  });

  it("stacks a vertical column in y order", () => {
    const frames = [frame("c", 5, 400), frame("a", 0, 0), frame("b", 10, 200)];
    expect(ids(sortFramesByPosition(frames))).toEqual(["a", "b", "c"]);
  });
});

describe("getSlides", () => {
  it("ignores non-frames and deleted frames", () => {
    const elements = [
      { id: "r", type: "rectangle", x: 0, y: 0, width: 1, height: 1 },
      frame("gone", 0, 0, undefined, { isDeleted: true }),
      frame("f", 0, 0),
      null,
    ];
    expect(ids(getSlides(elements))).toEqual(["f"]);
  });

  it("puts explicitly ordered frames first, then appends the rest by position", () => {
    const elements = [
      frame("p2", 400, 0),
      frame("o1", 800, 800, { order: 1 }),
      frame("p1", 0, 0),
      frame("o0", 900, 900, { order: 0 }),
    ];
    const slides = getSlides(elements);
    expect(ids(slides)).toEqual(["o0", "o1", "p1", "p2"]);
    expect(slides.map((s) => s.index)).toEqual([0, 1, 2, 3]);
    expect(slides.map((s) => s.hasExplicitOrder)).toEqual([
      true,
      true,
      false,
      false,
    ]);
  });

  it("breaks order ties by position", () => {
    const elements = [
      frame("b", 400, 0, { order: 3 }),
      frame("a", 0, 0, { order: 3 }),
    ];
    expect(ids(getSlides(elements))).toEqual(["a", "b"]);
  });

  it("exposes hidden and notes, and filters hidden for presenting", () => {
    const slides = getSlides([
      frame("a", 0, 0, { hidden: true, notes: "secret" }),
      frame("b", 400, 0),
    ]);
    expect(slides[0]).toMatchObject({ hidden: true, notes: "secret" });
    expect(slides[1]).toMatchObject({ hidden: false, notes: "" });
    expect(ids(getVisibleSlides(slides))).toEqual(["b"]);
  });
});

describe("reordering", () => {
  it("moves an item", () => {
    expect(moveItem(["a", "b", "c"], 0, 2)).toEqual(["b", "c", "a"]);
    expect(moveItem(["a", "b", "c"], 2, 0)).toEqual(["c", "a", "b"]);
    expect(moveItem(["a", "b"], 0, 5)).toEqual(["a", "b"]);
  });

  it("patches only frames whose order changes, preserving other slide data", () => {
    const elements = [
      frame("a", 0, 0, { order: 0, notes: "keep" }),
      frame("b", 400, 0, { order: 1 }),
      frame("c", 800, 0),
    ];
    const patches = computeOrderPatches(elements, ["a", "c", "b"]);
    expect([...patches.keys()].sort()).toEqual(["b", "c"]);
    expect(patches.get("c")).toEqual({ slide: { order: 1 } });
    expect(patches.get("b")).toEqual({ slide: { order: 2 } });

    const applied = elements.map((el) =>
      patches.has(el.id) ? { ...el, customData: patches.get(el.id) } : el,
    );
    expect(ids(getSlides(applied))).toEqual(["a", "c", "b"]);
    expect(getSlides(applied)[0].notes).toBe("keep");
  });

  it("ignores unknown ids", () => {
    expect(computeOrderPatches([frame("a", 0, 0)], ["zzz"]).size).toBe(0);
  });
});

describe("deck ratio", () => {
  it("flags frames far from 16:9", () => {
    expect(isFarFromRatio({ width: 1600, height: 900 })).toBe(false);
    expect(isFarFromRatio({ width: 1200, height: 900 })).toBe(true);
    expect(isFarFromRatio({ width: 1200, height: 900 }, 4 / 3)).toBe(false);
    expect(isFarFromRatio({ width: 0, height: 900 })).toBe(true);
  });
});

describe("frame content", () => {
  const f = frame("f", 0, 0, undefined, { width: 100, height: 100 });
  const el = (id: string, x: number, y: number, extra: object = {}) => ({
    id,
    type: "rectangle",
    x,
    y,
    width: 20,
    height: 20,
    ...extra,
  });

  it("includes children, and unattached elements that overlap the frame", () => {
    const elements = [
      f,
      el("child-outside", 500, 500, { frameId: "f" }),
      el("loose-inside", 10, 10),
      el("loose-edge", 90, 90),
      el("loose-outside", 300, 0),
      el("other-frame-child", 10, 10, { frameId: "g" }),
      el("deleted", 10, 10, { isDeleted: true }),
    ];
    expect(getFrameContent(elements, f).map((e) => e.id)).toEqual([
      "child-outside",
      "loose-inside",
      "loose-edge",
    ]);
  });

  it("includes overlapping content of frames nested in or around the frame", () => {
    const outer = frame("outer", 0, 0, undefined, { width: 400, height: 400 });
    // sticks out of the overview a little: still nested
    const inner = frame("inner", 310, 10, undefined, {
      width: 100,
      height: 100,
    });
    // overlaps the overview's edge only: a separate slide
    const beside = frame("beside", 390, 0, undefined, {
      width: 400,
      height: 400,
    });
    const elements = [
      outer,
      inner,
      beside,
      el("by-inner", 330, 30, { frameId: "inner" }),
      el("by-outer", 350, 50, { frameId: "outer" }),
      el("by-outer-elsewhere", 10, 300, { frameId: "outer" }),
      el("by-beside", 380, 200, { frameId: "beside" }),
    ];
    const content = (f: Parameters<typeof getFrameContent>[1]) =>
      getFrameContent(elements, f)
        .filter((e) => e.type !== "frame")
        .map((e) => e.id);
    expect(content(outer)).toEqual([
      "by-inner",
      "by-outer",
      "by-outer-elsewhere",
    ]);
    expect(content(inner)).toEqual(["by-inner", "by-outer"]);
    expect(content(beside)).toEqual(["by-beside"]);
  });

  it("keeps the label of an included arrow even when its saved position is elsewhere", () => {
    const arrow = el("arrow", 10, 10, { frameId: "f" });
    const staleLabel = {
      ...el("label", 5000, 5000),
      type: "text",
      frameId: "f",
      containerId: "arrow",
    };
    const looseShape = el("loose", 20, 20);
    const looseLabel = {
      ...el("loose-label", 9000, 9000),
      type: "text",
      containerId: "loose",
    };
    const ids = getFrameContent(
      [f, staleLabel, arrow, looseLabel, looseShape],
      f,
    ).map((e) => e.id);
    // scene order kept
    expect(ids).toEqual(["label", "arrow", "loose-label", "loose"]);
  });

  it("uses points for linear elements and widens rotated ones", () => {
    expect(
      getApproxBounds({
        ...el("a", 100, 100),
        type: "arrow",
        points: [
          [0, 0],
          [-150, 30],
        ],
      }),
    ).toEqual([-50, 100, 100, 130]);
    const [x1, , x2] = getApproxBounds({
      ...el("r", 0, 0),
      width: 100,
      height: 0,
      angle: Math.PI / 2,
    });
    expect(x1).toBeCloseTo(0);
    expect(x2).toBeCloseTo(100);
    // an arrow starting right of the frame but drawn back into it counts
    expect(
      ids(
        getFrameContent(
          [
            {
              ...el("arrow", 150, 50),
              type: "arrow",
              points: [
                [0, 0],
                [-100, 0],
              ] as [number, number][],
            },
          ],
          f,
        ),
      ),
    ).toEqual(["arrow"]);
  });
});

describe("arrow label centre", () => {
  it("uses the middle point, or the middle of the middle segment", () => {
    expect(
      getArrowLabelCenter({
        x: 100,
        y: 50,
        points: [
          [0, 0],
          [40, 10],
          [80, 0],
        ],
      }),
    ).toEqual([140, 60]);
    expect(
      getArrowLabelCenter({
        x: 100,
        y: 50,
        points: [
          [0, 0],
          [20, 0],
          [60, 40],
          [80, 40],
        ],
      }),
    ).toEqual([140, 70]);
    expect(getArrowLabelCenter({ x: 0, y: 0, points: [[0, 0]] })).toBeNull();
  });
});
