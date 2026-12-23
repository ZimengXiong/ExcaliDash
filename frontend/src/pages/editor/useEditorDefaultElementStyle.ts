/**
 * Default style for new shapes in the editor: picks the board or personal
 * default when the board opens, and backs the main-menu actions that set or
 * clear the board default.
 */
import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
} from "react";
import type { MutableRefObject } from "react";
import { CaptureUpdateAction } from "@excalidraw/excalidraw";
import { toast } from "sonner";
import { translateCurrent } from "../../i18n";
import { usePreference } from "../../context/PreferencesContext";
import {
  BOARD_DEFAULT_STYLE_KEY,
  captureDefaultElementStyle,
  normalizeDefaultElementStyle,
  resolveDefaultElementStyle,
  toCurrentItemAppState,
  type DefaultElementStyle,
} from "../../utils/defaultElementStyle";

type EnqueueSceneSave = (
  drawingId: string,
  elements: readonly any[],
  appState: any,
  files?: Record<string, any>,
  options?: {
    suppressErrors?: boolean;
    appStatePatch?: Record<string, unknown>;
  },
) => Promise<void>;

type UseEditorDefaultElementStyleParams = {
  drawingId?: string;
  canEdit: boolean;
  isReady: boolean;
  excalidrawAPI: MutableRefObject<any>;
  enqueueSceneSave: EnqueueSceneSave;
  setBoardDefaultStyle: (style: DefaultElementStyle | null) => void;
};

const NO_STYLE: DefaultElementStyle = {};

const signature = (style: DefaultElementStyle | null) =>
  style ? JSON.stringify(style) : "";

export const useEditorDefaultElementStyle = ({
  drawingId,
  canEdit,
  isReady,
  excalidrawAPI,
  enqueueSceneSave,
  setBoardDefaultStyle,
}: UseEditorDefaultElementStyleParams) => {
  const [personalPreference] = usePreference("defaultElementStyle", NO_STYLE);
  const personalStyle = useMemo(
    () => normalizeDefaultElementStyle(personalPreference),
    [personalPreference],
  );
  const personalStyleRef = useRef(personalStyle);
  // Layout effect: runs before the scene loader's effect in the same commit.
  useLayoutEffect(() => {
    personalStyleRef.current = personalStyle;
  }, [personalStyle]);
  // What the board opened with, so a late preference load can catch up once.
  const openedWithRef = useRef<{
    source: "board" | "personal" | "none";
    signature: string;
    caughtUp: boolean;
  }>({ source: "none", signature: "", caughtUp: false });

  // Called by the scene loader with the stored appState. Reads the personal
  // default through a ref: making it a loader dependency would reload the
  // scene whenever preferences finish loading.
  const resolveInitialStyleAppState = useCallback(
    (storedAppState: Record<string, unknown> | null | undefined) => {
      const { source, style } = resolveDefaultElementStyle(
        storedAppState,
        personalStyleRef.current,
      );
      openedWithRef.current = {
        source,
        signature: signature(style),
        caughtUp: false,
      };
      setBoardDefaultStyle(source === "board" ? style : null);
      return toCurrentItemAppState(style);
    },
    [setBoardDefaultStyle],
  );

  // Preferences come from localStorage first and the server shortly after. On
  // a browser that has never stored them, the board can open before they
  // arrive; apply the personal default once when it does. Later changes wait
  // for the next open so nobody's pen changes mid-drawing.
  useEffect(() => {
    const editor = excalidrawAPI.current;
    const opened = openedWithRef.current;
    if (!isReady || !editor || !personalStyle) return;
    if (opened.source === "board" || opened.caughtUp) return;
    if (signature(personalStyle) === opened.signature) return;
    opened.caughtUp = true;
    editor.updateScene({
      appState: toCurrentItemAppState(personalStyle),
      captureUpdate: CaptureUpdateAction.NEVER,
    });
  }, [excalidrawAPI, isReady, personalStyle]);

  // Menu actions: plain functions, since the menu re-renders with the editor.
  // The key goes out through the ordinary save queue, so it is version-guarded
  // and serialized with autosaves like any other edit.
  const saveBoardDefaultStyle = async (style: DefaultElementStyle | null) => {
    const editor = excalidrawAPI.current;
    if (!canEdit || !drawingId || !editor) return false;
    try {
      await enqueueSceneSave(
        drawingId,
        editor.getSceneElementsIncludingDeleted(),
        editor.getAppState(),
        editor.getFiles?.() || {},
        {
          suppressErrors: false,
          appStatePatch: { [BOARD_DEFAULT_STYLE_KEY]: style },
        },
      );
    } catch {
      // The save pipeline already told the user why it failed.
      return false;
    }
    setBoardDefaultStyle(style);
    return true;
  };

  const handleSetBoardDefaultStyle = async () => {
    const style = captureDefaultElementStyle(
      excalidrawAPI.current?.getAppState?.(),
    );
    if (!style) return;
    if (await saveBoardDefaultStyle(style)) {
      toast.success(translateCurrent("editor.boardDefault.saved"));
    }
  };

  const handleClearBoardDefaultStyle = async () => {
    if (await saveBoardDefaultStyle(null)) {
      toast.success(translateCurrent("editor.boardDefault.cleared"));
    }
  };

  return {
    resolveInitialStyleAppState,
    handleSetBoardDefaultStyle,
    handleClearBoardDefaultStyle,
  };
};
