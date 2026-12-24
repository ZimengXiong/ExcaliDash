import { useCallback, useEffect, useLayoutEffect, useRef } from "react";
import type { NavigateFunction } from "react-router-dom";
import type { MutableRefObject } from "react";
import { toast } from "sonner";
import { translateCurrent } from "../../i18n";
import * as api from "../../api";
import { dropInvalidOrderKeys, sortByOrderKey } from "../../utils/orderKeys";
import { loadDrawing } from "../../utils/drawingPrefetch";
import {
  rehydrateFilesProgressive,
  withoutStoredSvgs,
} from "../../utils/rehydrateFiles";
import {
  getElementOrder,
  getPersistedAppState,
  hasRenderableElements,
} from "./shared";
import { rebaseLibrary, resetLibrarySync } from "./librarySync";
import { createSceneBase, matchesScene, type SceneBase } from "./sceneBase";
import type { SceneStore } from "./useSceneStore";
import { classifyUploadError, getUploadBackoffMs } from "./uploadRetryPolicy";
import type { CachedScene, StoredDraft } from "../../utils/sceneCache";
import { reconcileElements, type CommittedScene } from "../../utils/sync";

type AccessLevel = "none" | "view" | "edit" | "owner";

type SceneLoaderParams = {
  id: string | undefined;
  user: unknown;
  isReady: boolean;
  canEdit: boolean;
  debouncedSaveLibrary: (items: any[]) => void;
  location: {
    pathname: string;
    search: string;
    hash: string;
  };
  navigate: NavigateFunction;
  refs: {
    committedScene?: CommittedScene;
    elementVersionMap: MutableRefObject<Map<string, any>>;
    saveQueue: MutableRefObject<Promise<void>>;
    latestElements: MutableRefObject<readonly any[]>;
    initialSceneElements: MutableRefObject<readonly any[]>;
    latestFiles: MutableRefObject<any>;
    isSyncing: MutableRefObject<boolean>;
    lastSyncedFiles: MutableRefObject<Record<string, any>>;
    lastSyncedElementOrder: MutableRefObject<readonly string[] | null>;
    lastPersistedFiles: MutableRefObject<Record<string, any>>;
    currentDrawingVersion: MutableRefObject<number | null>;
    sceneBase?: MutableRefObject<SceneBase | null>;
    lastPersistedElements: MutableRefObject<readonly any[]>;
    suspiciousBlankLoad: MutableRefObject<boolean>;
    hasSceneChangesSinceLoad: MutableRefObject<boolean>;
    localSceneRevision: MutableRefObject<number>;
    savedSceneRevision: MutableRefObject<number>;
    excalidrawAPI: MutableRefObject<any>;
    latestAppState: MutableRefObject<any>;
    isBootstrappingScene: MutableRefObject<boolean>;
    hasHydratedInitialScene: MutableRefObject<boolean>;
  };
  setAccessLevel: (accessLevel: AccessLevel) => void;
  setDrawingName: (name: string) => void;
  setInitialData: (data: any) => void;
  setIsReady: (ready: boolean) => void;
  setIsSceneLoading: (loading: boolean) => void;
  setLoadError: (error: string | null) => void;
  setIsSceneConfirmed?: (confirmed: boolean) => void;
  sceneStore?: Pick<
    SceneStore,
    "readScene" | "readUnsavedDrafts" | "claimDrafts" | "cacheScene" | "forget"
  >;
  onDraftRecovered?: () => void;
  recordElementVersion: (element: any) => void;
  normalizeImageElementStatus: (
    elements?: readonly any[],
    files?: Record<string, any> | null,
  ) => readonly any[];
  // currentItem* appState for the default style new shapes start with.
  resolveInitialStyleAppState?: (
    storedAppState: Record<string, unknown> | null | undefined,
  ) => Record<string, unknown>;
};

const mergeDrafts = (
  drafts: readonly StoredDraft[],
  version: number,
  serverElements: readonly any[],
  serverFiles: Record<string, any>,
  serverAppState: Record<string, any>,
) => {
  let elements = serverElements;
  let files = serverFiles;
  let appState = serverAppState;
  for (const draft of drafts) {
    const merged = reconcileElements(elements, draft.elements, undefined, true);
    elements = sortByOrderKey(merged) ?? merged;
    files = { ...draft.files, ...files };
    if (draft.appState && draft.baseVersion === version) {
      appState = { ...appState, ...draft.appState };
    }
  }
  const recovered =
    appState !== serverAppState ||
    elements.length !== serverElements.length ||
    elements.some((element, index) => element !== serverElements[index]);
  return { elements, files, appState, recovered };
};

const waitForReconnect = (attempt: number, isCancelled: () => boolean) =>
  new Promise<void>((resolve) => {
    const finish = () => {
      window.clearTimeout(timer);
      window.clearInterval(watcher);
      window.removeEventListener("online", finish);
      resolve();
    };
    const timer = window.setTimeout(
      finish,
      getUploadBackoffMs(attempt) * (0.75 + Math.random() * 0.5),
    );
    const watcher = window.setInterval(() => {
      if (isCancelled()) finish();
    }, 1000);
    window.addEventListener("online", finish);
  });

const buildEmptyScene = () => ({
  elements: [],
  appState: {
    viewBackgroundColor: "#ffffff",
    gridSize: null,
    collaborators: new Map(),
  },
  files: {},
  scrollToContent: true,
});

export const useEditorSceneLoader = ({
  id,
  user,
  isReady,
  canEdit,
  debouncedSaveLibrary,
  location,
  navigate,
  refs,
  setAccessLevel,
  setDrawingName,
  setInitialData,
  setIsReady,
  setIsSceneLoading,
  setLoadError,
  setIsSceneConfirmed,
  sceneStore,
  onDraftRecovered,
  recordElementVersion,
  normalizeImageElementStatus,
  resolveInitialStyleAppState,
}: SceneLoaderParams) => {
  const latest = useRef({ sceneStore, onDraftRecovered });
  useLayoutEffect(() => {
    latest.current = { sceneStore, onDraftRecovered };
  }, [onDraftRecovered, sceneStore]);
  const resetRefs = useCallback(() => {
    refs.isBootstrappingScene.current = true;
    refs.hasHydratedInitialScene.current = false;
    refs.elementVersionMap.current.clear();
    refs.saveQueue.current = Promise.resolve();
    refs.latestElements.current = [];
    refs.initialSceneElements.current = [];
    refs.latestFiles.current = {};
    refs.lastSyncedFiles.current = {};
    refs.lastSyncedElementOrder.current = null;
    refs.lastPersistedFiles.current = {};
    refs.currentDrawingVersion.current = null;
    if (refs.sceneBase) refs.sceneBase.current = null;
    refs.lastPersistedElements.current = [];
    refs.committedScene?.reset(null, []);
    refs.suspiciousBlankLoad.current = false;
    refs.hasSceneChangesSinceLoad.current = false;
    refs.savedSceneRevision.current = refs.localSceneRevision.current;
    refs.excalidrawAPI.current = null;
  }, [refs]);

  // Depend on the user id scalar, not the user object identity: a new object
  // reference for the same logged-in user must not re-run the loader (which
  // would reset refs and re-fetch mid-session).
  const userId =
    typeof user === "object" && user !== null && "id" in user
      ? (user as { id?: unknown }).id
      : undefined;
  const userIdKey = typeof userId === "string" ? userId : null;
  const libraryLoad = useRef<{
    request: Promise<Awaited<ReturnType<typeof api.getLibrary>> | null>;
  } | null>(null);

  useEffect(() => {
    // A slow, stale load must never write its result into the persistence refs
    // after the user has navigated to a different drawing — that is how one
    // drawing's data used to leak into another. The cleanup flips this flag and
    // every post-await step bails on it.
    let cancelled = false;
    resetRefs();
    setIsReady(false);
    setIsSceneConfirmed?.(false);
    setIsSceneLoading(true);
    setLoadError(null);
    setInitialData(null);

    const { sceneStore } = latest.current;
    let shown: CachedScene | null = null;
    let serverAnswered = false;
    const showCachedScene = (cached: CachedScene | null) => {
      if (!cached || cancelled || serverAnswered || shown) return;
      shown = cached;
      const files = cached.files ?? {};
      const elements = normalizeImageElementStatus(
        dropInvalidOrderKeys(cached.elements),
        files,
      );
      refs.latestElements.current = elements;
      refs.latestFiles.current = files;
      setDrawingName(cached.name);
      setInitialData({
        elements,
        appState: {
          ...getPersistedAppState(cached.appState),
          collaborators: new Map(),
        },
        files: withoutStoredSvgs(files),
        scrollToContent: true,
      });
      setIsSceneLoading(false);
    };

    const loadConfirmedDrawing = async (drawingId: string) => {
      const cached = sceneStore?.readScene().catch(() => null);
      void cached?.then(showCachedScene);
      for (let attempt = 1; ; attempt++) {
        try {
          const data = await loadDrawing(drawingId);
          serverAnswered = true;
          return data;
        } catch (error) {
          await cached;
          if (cancelled || !shown || classifyUploadError(error) !== "retryable")
            throw error;
          if (attempt === 1) {
            setAccessLevel("view");
            toast.warning(translateCurrent("editor.load.offline"));
          }
          await waitForReconnect(attempt, () => cancelled);
          if (cancelled) throw error;
        }
      }
    };

    const waitForEditor = async () => {
      while (!cancelled) {
        const editor = refs.excalidrawAPI.current;
        if (editor && editor.getAppState?.()?.isLoading === false)
          return editor;
        await new Promise((resolve) => window.setTimeout(resolve, 30));
      }
      return null;
    };

    const replaceShownScene = async (
      appState: Record<string, any>,
      files: Record<string, any> = {},
      elements?: readonly any[],
    ) => {
      const { restoreElements } = await import("@excalidraw/excalidraw");
      const editor = await waitForEditor();
      if (!editor || cancelled) return;
      refs.isSyncing.current = true;
      try {
        const inlineFiles = Object.values(files).filter((file) =>
          file?.dataURL?.startsWith("data:"),
        );
        if (inlineFiles.length > 0) editor.addFiles(inlineFiles);
        editor.updateScene({
          ...(elements
            ? {
                elements: restoreElements(elements as any, null, {
                  repairBindings: true,
                  refreshDimensions: false,
                }),
              }
            : {}),
          appState,
          captureUpdate: "NEVER",
        });
      } finally {
        refs.isSyncing.current = false;
      }
    };

    const loadData = async () => {
      if (!id) {
        if (cancelled) return;
        const emptyScene = buildEmptyScene();
        setInitialData({
          ...emptyScene,
          appState: {
            ...emptyScene.appState,
            ...resolveInitialStyleAppState?.(null),
          },
        });
        setIsSceneLoading(false);
        return;
      }
      try {
        const drafts = sceneStore?.readUnsavedDrafts().catch(() => []);
        const data = await loadConfirmedDrawing(id);
        if (cancelled) return;
        if (
          !Array.isArray(data.elements) ||
          typeof data.version !== "number" ||
          !Number.isInteger(data.version) ||
          (data.accessLevel !== "view" &&
            data.accessLevel !== "edit" &&
            data.accessLevel !== "owner")
        ) {
          throw new Error("Unexpected response while loading drawing");
        }
        const canRecover = data.accessLevel !== "view";
        const unsaved = canRecover ? ((await drafts) ?? []) : [];
        if (cancelled) return;
        const merged = mergeDrafts(
          unsaved,
          data.version,
          data.elements,
          data.files || {},
          data.appState || {},
        );
        sceneStore?.claimDrafts(unsaved, merged.recovered);
        setDrawingName(data.name);
        const rawElements = merged.elements;
        // Paint first, stream images in. In S3 (or db-ref) mode the loaded
        // files carry `/api/files/...` (or public S3) references rather than
        // inline data: URLs. We no longer await re-inlining before the first
        // paint — the scene renders immediately with whatever is inline and the
        // referenced files stream into the canvas as each fetch lands. Inline
        // image elements are flipped to `saved` so they render at once; ref-only
        // elements stay non-saved and show Excalidraw's own loading state until
        // their bytes arrive.
        const files: Record<string, any> = merged.files;
        // A malformed order key makes Excalidraw's restore throw and the
        // editor never finishes loading.
        const elements = normalizeImageElementStatus(
          dropInvalidOrderKeys(rawElements),
          files,
        );
        const hasPreview =
          (data as { hasPreview?: boolean }).hasPreview === true ||
          (typeof data.preview === "string" && data.preview.trim().length > 0);
        const loadedRenderable = hasRenderableElements(elements);
        refs.suspiciousBlankLoad.current = !loadedRenderable && hasPreview;
        refs.hasSceneChangesSinceLoad.current = false;
        refs.latestElements.current = elements;
        refs.initialSceneElements.current = elements;
        refs.latestFiles.current = files;
        refs.lastSyncedFiles.current = files;
        refs.lastSyncedElementOrder.current = getElementOrder(elements);
        refs.lastPersistedFiles.current = merged.recovered
          ? data.files || {}
          : files;
        refs.currentDrawingVersion.current = data.version;
        const serverBase = createSceneBase(
          data.version,
          data.elements,
          data.appState,
          data.files,
        );
        if (refs.sceneBase) refs.sceneBase.current = serverBase;
        refs.lastPersistedElements.current = merged.recovered
          ? data.elements
          : elements;
        refs.committedScene?.reset(data.version, data.elements);
        elements.forEach((element: any) => recordElementVersion(element));
        const persistedAppState = getPersistedAppState(merged.appState);
        const hydratedAppState = {
          ...persistedAppState,
          collaborators: new Map(),
        };
        refs.latestAppState.current = hydratedAppState;
        const styleAppState = resolveInitialStyleAppState?.(data.appState);
        if (!shown) {
          setInitialData({
            elements,
            appState: { ...hydratedAppState, ...styleAppState },
            files: withoutStoredSvgs(files),
            scrollToContent: true,
          });
        } else if (merged.recovered || !matchesScene(serverBase, shown)) {
          await replaceShownScene(
            { ...persistedAppState, ...styleAppState },
            files,
            elements,
          );
          if (cancelled) return;
        } else if (styleAppState && Object.keys(styleAppState).length > 0) {
          await replaceShownScene(styleAppState);
          if (cancelled) return;
        }
        setAccessLevel(data.accessLevel);
        setIsSceneConfirmed?.(true);
        sceneStore?.cacheScene({
          name: data.name,
          version: data.version,
          elements: data.elements,
          appState: data.appState || {},
          files: data.files || {},
        });
        if (merged.recovered) latest.current.onDraftRecovered?.();

        // Stream referenced files into the canvas as they land. Each hydrated
        // dataURL is written into latestFiles AND lastSyncedFiles/
        // lastPersistedFiles for the same fileId in the same step: this mirrors
        // how compressedFilesResult is handled in useEditorPersistence, so the
        // freshly-inlined bytes are never diffed by getFilesDelta as a "changed
        // file" and re-uploaded/re-saved. `isSyncing` wraps the addFiles push so
        // it doesn't trigger the broadcast/save loop. Every callback bails when
        // the effect is cancelled (stale-load guard); files that resolve before
        // the Excalidraw API is registered queue and flush once it appears.
        const pendingCanvasFiles: Record<string, any>[] = [];
        let flushScheduled = false;
        const pushToCanvas = (batch: Record<string, any>[]): boolean => {
          const excalidrawApi = refs.excalidrawAPI.current;
          if (!excalidrawApi || typeof excalidrawApi.addFiles !== "function") {
            return false;
          }
          refs.isSyncing.current = true;
          try {
            excalidrawApi.addFiles(batch);
          } finally {
            refs.isSyncing.current = false;
          }
          return true;
        };
        const flushPendingCanvasFiles = () => {
          flushScheduled = false;
          if (cancelled || pendingCanvasFiles.length === 0) return;
          if (pushToCanvas(pendingCanvasFiles)) {
            pendingCanvasFiles.length = 0;
            return;
          }
          if (!flushScheduled) {
            flushScheduled = true;
            setTimeout(flushPendingCanvasFiles, 50);
          }
        };
        const handleFileReady = (
          fileId: string,
          hydratedFile: Record<string, any>,
        ) => {
          if (cancelled) return;
          refs.latestFiles.current = {
            ...refs.latestFiles.current,
            [fileId]: hydratedFile,
          };
          refs.lastSyncedFiles.current = {
            ...refs.lastSyncedFiles.current,
            [fileId]: hydratedFile,
          };
          refs.lastPersistedFiles.current = {
            ...refs.lastPersistedFiles.current,
            [fileId]: hydratedFile,
          };
          if (!pushToCanvas([hydratedFile])) {
            pendingCanvasFiles.push(hydratedFile);
            if (!flushScheduled) {
              flushScheduled = true;
              setTimeout(flushPendingCanvasFiles, 50);
            }
          }
        };
        void rehydrateFilesProgressive(files, handleFileReady, () => cancelled);
      } catch (err) {
        if (cancelled) return;
        console.error("Failed to load drawing", err);
        let message = translateCurrent("editor.load.failed");
        if (api.isAxiosError(err)) {
          const status = err.response?.status;
          if (
            status === 403 ||
            (status === 404 && typeof err.response?.data === "object")
          )
            sceneStore?.forget();
          const responseMessage =
            typeof err.response?.data?.message === "string"
              ? err.response.data.message
              : null;
          if (responseMessage) {
            message = responseMessage;
          } else if (err.response?.status === 403) {
            message = translateCurrent("editor.load.forbidden");
          } else if (err.response?.status === 404) {
            message = translateCurrent("editor.load.notFound");
          }
          if (
            err.response?.status === 403 &&
            id &&
            location.pathname.startsWith("/editor/")
          ) {
            navigate(`/shared/${id}${location.search}${location.hash}`, {
              replace: true,
            });
            return;
          }
        }
        toast.error(message);
        refs.latestElements.current = [];
        refs.initialSceneElements.current = [];
        refs.latestFiles.current = {};
        refs.lastSyncedFiles.current = {};
        refs.lastSyncedElementOrder.current = null;
        refs.lastPersistedFiles.current = {};
        refs.currentDrawingVersion.current = null;
        refs.lastPersistedElements.current = [];
        refs.suspiciousBlankLoad.current = false;
        refs.hasSceneChangesSinceLoad.current = false;
        setLoadError(message);
        setInitialData(null);
      } finally {
        if (!cancelled) setIsSceneLoading(false);
      }
    };

    loadData();
    return () => {
      cancelled = true;
    };
  }, [
    id,
    location.hash,
    location.pathname,
    location.search,
    navigate,
    normalizeImageElementStatus,
    recordElementVersion,
    refs,
    resetRefs,
    resolveInitialStyleAppState,
    setAccessLevel,
    setDrawingName,
    setInitialData,
    setIsReady,
    setIsSceneConfirmed,
    setIsSceneLoading,
    setLoadError,
    userIdKey,
  ]);

  useEffect(() => {
    if (!id || !userIdKey) return;
    // Edits made before hydration are relative to the empty canvas library.
    void resetLibrarySync([]);
    libraryLoad.current = {
      request: api.getLibrary().catch((error) => {
        console.warn("Failed to load library:", error);
        return null;
      }),
    };
    return () => {
      libraryLoad.current = null;
    };
  }, [id, userIdKey, location.hash, location.pathname, location.search]);

  useEffect(() => {
    const load = libraryLoad.current;
    const editor = refs.excalidrawAPI.current;
    if (!isReady || !load || !editor) return;
    let cancelled = false;
    const canHydrate = () =>
      !cancelled &&
      libraryLoad.current === load &&
      refs.excalidrawAPI.current === editor;
    void load.request
      .then((items) => {
        if (!items || !canHydrate()) return;
        return editor.updateLibrary({
          // Merge inside Excalidraw's update queue: an edit or #addLibrary
          // import made while loading is relative to the empty library, so
          // keep it on top of the server items instead of dropping either.
          libraryItems: (currentItems: readonly any[]) => {
            if (!canHydrate()) return currentItems;
            void resetLibrarySync(items);
            return rebaseLibrary([], currentItems, items);
          },
        });
      })
      .catch((error) => console.warn("Failed to hydrate library:", error));
    return () => {
      cancelled = true;
    };
  }, [isReady, refs]);

  return useCallback(
    (items: readonly any[]) => {
      if (!libraryLoad.current) return;
      if (canEdit) debouncedSaveLibrary([...items]);
    },
    [canEdit, debouncedSaveLibrary],
  );
};
