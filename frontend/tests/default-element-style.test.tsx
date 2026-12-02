import React, { useLayoutEffect } from "react";
import { act, create, type ReactTestRenderer } from "react-test-renderer";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  captureDefaultElementStyle,
  normalizeDefaultElementStyle,
  resolveDefaultElementStyle,
  toCurrentItemAppState,
} from "../src/utils/defaultElementStyle";
import { getPersistedAppState } from "../src/pages/editor/shared";
import { useEditorDefaultElementStyle } from "../src/pages/editor/useEditorDefaultElementStyle";

const { preference } = vi.hoisted(() => ({
  preference: { value: undefined as unknown },
}));
vi.mock("@excalidraw/excalidraw", () => ({
  CaptureUpdateAction: { IMMEDIATELY: "IMMEDIATELY", NEVER: "NEVER" },
}));
vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn() } }));
vi.mock("../src/context/PreferencesContext", () => ({
  usePreference: (_key: string, fallback: unknown) => [
    preference.value ?? fallback,
    vi.fn(),
  ],
}));

const architect = {
  strokeColor: "#1971c2",
  backgroundColor: "transparent",
  fillStyle: "solid" as const,
  strokeWidth: 1,
  strokeStyle: "solid" as const,
  roughness: 0,
  roundness: "sharp" as const,
  fontFamily: 6,
  fontSize: 20,
};
const cartoon = { strokeColor: "#e03131", roughness: 2 };

describe("default element style values", () => {
  it("maps every field onto Excalidraw's currentItem appState", () => {
    expect(toCurrentItemAppState(architect)).toEqual({
      currentItemStrokeColor: "#1971c2",
      currentItemBackgroundColor: "transparent",
      currentItemFillStyle: "solid",
      currentItemStrokeWidth: 1,
      currentItemStrokeStyle: "solid",
      currentItemRoughness: 0,
      currentItemRoundness: "sharp",
      currentItemFontFamily: 6,
      currentItemFontSize: 20,
    });
    expect(toCurrentItemAppState(null)).toEqual({});
  });

  it("captures the style panel's current choices and nothing else", () => {
    expect(
      captureDefaultElementStyle({
        ...toCurrentItemAppState(architect),
        currentItemOpacity: 50,
        viewBackgroundColor: "#000000",
      }),
    ).toEqual(architect);
  });

  it("drops values the server would reject", () => {
    expect(
      normalizeDefaultElementStyle({
        strokeColor: "<b>",
        roughness: 1.5,
        fontFamily: "Virgil",
        fontSize: 28,
      }),
    ).toEqual({ fontSize: 28 });
    expect(normalizeDefaultElementStyle({ roughness: 7 })).toBeNull();
    expect(normalizeDefaultElementStyle("architect")).toBeNull();
  });

  it("uses the board default, then the personal default, then nothing", () => {
    expect(
      resolveDefaultElementStyle({ defaultElementStyle: architect }, cartoon),
    ).toEqual({ source: "board", style: architect });
    expect(resolveDefaultElementStyle({}, cartoon)).toEqual({
      source: "personal",
      style: cartoon,
    });
    expect(
      resolveDefaultElementStyle({ defaultElementStyle: null }, {}),
    ).toEqual({ source: "none", style: null });
  });

  it("lets a board default replace the personal default as a whole", () => {
    const { style } = resolveDefaultElementStyle(
      { defaultElementStyle: { roughness: 0 } },
      cartoon,
    );
    expect(style).toEqual({ roughness: 0 });
  });

  it("leaves the board default out of the appState an ordinary save sends", () => {
    expect(
      getPersistedAppState({
        viewBackgroundColor: "#ffffff",
        defaultElementStyle: architect,
      }),
    ).not.toHaveProperty("defaultElementStyle");
  });
});

describe("editor default element style", () => {
  let renderer: ReactTestRenderer | undefined;
  const ref = <T,>(current: T) => ({ current });

  const makeHarness = () => {
    let appState: Record<string, unknown> = {};
    const editor = {
      getAppState: () => appState,
      getSceneElementsIncludingDeleted: () => [],
      getFiles: () => ({}),
      updateScene: vi.fn(({ appState: patch }) => {
        appState = { ...appState, ...patch };
      }),
    };
    const input = {
      drawingId: "drawing",
      canEdit: true,
      isReady: false,
      excalidrawAPI: ref<any>(editor),
      enqueueSceneSave: vi.fn(async () => undefined),
      setBoardDefaultStyle: vi.fn(),
    };
    let hook!: ReturnType<typeof useEditorDefaultElementStyle>;
    function Harness(props: { isReady: boolean; version: number }) {
      const next = useEditorDefaultElementStyle({
        ...input,
        isReady: props.isReady,
      });
      useLayoutEffect(() => {
        hook = next;
      });
      return <>{props.version}</>;
    }
    const render = async (isReady: boolean, version = 0) => {
      await act(async () => {
        if (renderer) {
          renderer.update(<Harness isReady={isReady} version={version} />);
        } else {
          renderer = create(<Harness isReady={isReady} version={version} />);
        }
      });
    };
    return {
      editor,
      input,
      render,
      setAppState: (next: Record<string, unknown>) => {
        appState = next;
      },
      get hook() {
        return hook;
      },
    };
  };

  beforeEach(() => {
    preference.value = undefined;
  });
  afterEach(async () => {
    await act(async () => renderer?.unmount());
    renderer = undefined;
  });

  it("opens a board with its own default even when the user has one", async () => {
    preference.value = cartoon;
    const h = makeHarness();
    await h.render(false);
    expect(
      h.hook.resolveInitialStyleAppState({ defaultElementStyle: architect }),
    ).toEqual(toCurrentItemAppState(architect));
    expect(h.input.setBoardDefaultStyle).toHaveBeenLastCalledWith(architect);
    await h.render(true);
    expect(h.editor.updateScene).not.toHaveBeenCalled();
  });

  it("applies a personal default that loads after the board opened, once", async () => {
    const h = makeHarness();
    await h.render(false);
    expect(h.hook.resolveInitialStyleAppState({})).toEqual({});
    await h.render(true);
    expect(h.editor.updateScene).not.toHaveBeenCalled();

    preference.value = cartoon;
    await h.render(true, 1);
    expect(h.editor.updateScene).toHaveBeenCalledTimes(1);
    expect(h.editor.updateScene).toHaveBeenCalledWith({
      appState: toCurrentItemAppState(cartoon),
      captureUpdate: "NEVER",
    });

    preference.value = { roughness: 1 };
    await h.render(true, 2);
    expect(h.editor.updateScene).toHaveBeenCalledTimes(1);
  });

  it("saves the style picked in the editor as the board default, then clears it", async () => {
    const h = makeHarness();
    await h.render(true);
    h.setAppState(toCurrentItemAppState(architect));
    await act(async () => {
      await h.hook.handleSetBoardDefaultStyle();
    });
    expect(h.input.enqueueSceneSave).toHaveBeenLastCalledWith(
      "drawing",
      [],
      expect.any(Object),
      {},
      {
        suppressErrors: false,
        appStatePatch: { defaultElementStyle: architect },
      },
    );
    expect(h.input.setBoardDefaultStyle).toHaveBeenLastCalledWith(architect);

    await act(async () => {
      await h.hook.handleClearBoardDefaultStyle();
    });
    expect(h.input.enqueueSceneSave).toHaveBeenLastCalledWith(
      "drawing",
      [],
      expect.any(Object),
      {},
      { suppressErrors: false, appStatePatch: { defaultElementStyle: null } },
    );
    expect(h.input.setBoardDefaultStyle).toHaveBeenLastCalledWith(null);
  });

  it("keeps the menu state when the save fails", async () => {
    const h = makeHarness();
    h.input.enqueueSceneSave.mockRejectedValueOnce(new Error("offline"));
    await h.render(true);
    h.setAppState(toCurrentItemAppState(architect));
    await act(async () => {
      await h.hook.handleSetBoardDefaultStyle();
    });
    expect(h.input.setBoardDefaultStyle).not.toHaveBeenCalled();
  });
});
