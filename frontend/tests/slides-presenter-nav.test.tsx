import { act, create, type ReactTestRenderer } from "react-test-renderer";
import { describe, expect, it } from "vitest";
import {
  getStartIndex,
  keyToCommand,
  navigate,
} from "../src/pages/editor/slides/presenterNav";
import {
  startPresentation,
  stopPresentation,
  usePresenterRequest,
} from "../src/pages/editor/slides/presenterStore";

describe("presenter keys", () => {
  it("maps keyboard and clicker keys", () => {
    for (const key of ["ArrowRight", "ArrowDown", "PageDown", " ", "Enter"]) {
      expect(keyToCommand({ key }), key).toBe("next");
    }
    for (const key of ["ArrowLeft", "ArrowUp", "PageUp", "Backspace"]) {
      expect(keyToCommand({ key }), key).toBe("prev");
    }
    expect(keyToCommand({ key: "Home" })).toBe("first");
    expect(keyToCommand({ key: "End" })).toBe("last");
    expect(keyToCommand({ key: "b" })).toBe("black");
    expect(keyToCommand({ key: "B" })).toBe("black");
    expect(keyToCommand({ key: "Escape" })).toBe("exit");
    expect(keyToCommand({ key: "f" })).toBe("fullscreen");
    expect(keyToCommand({ key: "p" })).toBe("presenterView");
    expect(keyToCommand({ key: "P" })).toBe("presenterView");
    expect(keyToCommand({ key: "x" })).toBeNull();
  });

  it("leaves modified keys to the browser", () => {
    expect(keyToCommand({ key: "ArrowRight", ctrlKey: true })).toBeNull();
    expect(keyToCommand({ key: "f", metaKey: true })).toBeNull();
    expect(keyToCommand({ key: "b", altKey: true })).toBeNull();
  });
});

describe("presenter navigation", () => {
  it("moves through slides and stops on the end screen", () => {
    expect(navigate(0, 3, "next")).toBe(1);
    expect(navigate(2, 3, "next")).toBe(3); // end screen
    expect(navigate(3, 3, "next")).toBe(3);
    expect(navigate(3, 3, "prev")).toBe(2);
    expect(navigate(0, 3, "prev")).toBe(0);
    expect(navigate(2, 3, "first")).toBe(0);
    expect(navigate(0, 3, "last")).toBe(2);
  });

  it("copes with an empty deck and a deck that shrank", () => {
    expect(navigate(0, 0, "next")).toBe(0);
    expect(navigate(0, 0, "last")).toBe(0);
    expect(navigate(9, 3, "prev")).toBe(2);
  });

  it("starts at a slide, skipping hidden ones", () => {
    const slides = [
      { frameId: "a", hidden: false },
      { frameId: "b", hidden: true },
      { frameId: "c", hidden: false },
      { frameId: "d", hidden: true },
    ];
    expect(getStartIndex(slides, null)).toBe(0);
    expect(getStartIndex(slides, "a")).toBe(0);
    expect(getStartIndex(slides, "b")).toBe(1); // next visible = c
    expect(getStartIndex(slides, "c")).toBe(1);
    expect(getStartIndex(slides, "d")).toBe(0); // nothing after: first
    expect(getStartIndex(slides, "zzz")).toBe(0);
  });
});

describe("presenter store", () => {
  it("shares the open request with every subscriber", () => {
    const seen: string[] = [];
    const Probe = () => {
      const request = usePresenterRequest();
      seen.push(request.open ? `open:${request.startFrameId}` : "closed");
      return null;
    };
    let renderer: ReactTestRenderer | undefined;
    act(() => {
      renderer = create(<Probe />);
    });
    act(() => startPresentation("frame-1"));
    act(() => startPresentation());
    act(() => stopPresentation());
    act(() => renderer?.unmount());
    expect(seen).toEqual(["closed", "open:frame-1", "open:null", "closed"]);
  });
});
