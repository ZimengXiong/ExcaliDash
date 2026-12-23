import { useCallback, useEffect, useRef } from "react";
import type { NavigateFunction } from "react-router-dom";
import type { MutableRefObject } from "react";
import { toast } from "sonner";
import { translateCurrent } from "../../i18n";
import * as api from "../../api";
import type { CommittedScene } from "../../utils/sync";
import { dropInvalidOrderKeys } from "../../utils/orderKeys";
import { loadDrawing } from "../../utils/drawingPrefetch";
import { rehydrateFilesProgressive } from "../../utils/rehydrateFiles";
import {
  getElementOrder,
  getPersistedAppState,
  hasRenderableElements,
} from "./shared";
import { rebaseLibrary, resetLibrarySync } from "./librarySync";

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
  recordElementVersion,
  normalizeImageElementStatus,
  resolveInitialStyleAppState,
}: SceneLoaderParams) => {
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
    setIsSceneLoading(true);
    setLoadError(null);
    setInitialData(null);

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
        const data = await loadDrawing(id);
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
        setDrawingName(data.name);
        setAccessLevel(data.accessLevel);
        const rawElements = data.elements;
        // Paint first, stream images in. In S3 (or db-ref) mode the loaded
        // files carry `/api/files/...` (or public S3) references rather than
        // inline data: URLs. We no longer await re-inlining before the first
        // paint — the scene renders immediately with whatever is inline and the
        // referenced files stream into the canvas as each fetch lands. Inline
        // image elements are flipped to `saved` so they render at once; ref-only
        // elements stay non-saved and show Excalidraw's own loading state until
        // their bytes arrive.
        const files: Record<string, any> = data.files || {};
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
        refs.lastPersistedFiles.current = files;
        refs.currentDrawingVersion.current = data.version;
        refs.lastPersistedElements.current = elements;
        refs.committedScene?.reset(data.version, elements);
        elements.forEach((element: any) => recordElementVersion(element));
        const persistedAppState = getPersistedAppState(data.appState || {});
        const hydratedAppState = {
          ...persistedAppState,
          collaborators: new Map(),
        };
        refs.latestAppState.current = hydratedAppState;
        setInitialData({
          elements,
          appState: {
            ...hydratedAppState,
            ...resolveInitialStyleAppState?.(data.appState),
          },
          files,
          scrollToContent: true,
        });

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
