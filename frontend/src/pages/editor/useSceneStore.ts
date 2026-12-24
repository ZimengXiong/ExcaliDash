import { useEffect, useLayoutEffect, useMemo } from "react";
import type { MutableRefObject } from "react";
import {
  deleteDraft,
  forgetCachedDrawing,
  openSceneCache,
  readCachedScene,
  readDrafts,
  writeCachedScene,
  writeDraft,
  type CachedScene,
  type SceneDraft,
  type StoredDraft,
} from "../../utils/sceneCache";
import { getAuthSessionGeneration } from "../../utils/authSession";
import { uuidv4 } from "../../utils/uuid";
import {
  diffElements,
  findMissingFiles,
  hasAppStateChanged,
  hasSameElements,
  type SceneBase,
} from "./sceneBase";
import {
  applyUploadedFileRefs,
  getPersistedAppState,
  hasRenderableElements,
} from "./shared";
import type { UploadedFileRefs } from "./shared";

const DRAFT_INTERVAL_MS = 750;
const CACHE_INTERVAL_MS = 3000;

type SceneStoreRefs = {
  sceneBase: MutableRefObject<SceneBase | null>;
  currentDrawingVersion: MutableRefObject<number | null>;
  excalidrawAPI: MutableRefObject<any>;
  localSceneRevision: MutableRefObject<number>;
  savedSceneRevision: MutableRefObject<number>;
  latestAppState: MutableRefObject<any>;
  suspiciousBlankLoad: MutableRefObject<boolean>;
  uploadedRefs: MutableRefObject<UploadedFileRefs>;
};

type SceneState = {
  drawingName: string;
  canEdit: boolean;
  resolveSafeSnapshot: (candidate?: readonly any[]) => {
    snapshot: readonly any[];
    prevented: boolean;
  };
};

type UseSceneStoreParams = SceneState & {
  drawingId: string | undefined;
  userId: string | null;
  refs: SceneStoreRefs;
};

export type SceneStore = {
  readScene: () => Promise<CachedScene | null>;
  readUnsavedDrafts: () => Promise<StoredDraft[]>;
  claimDrafts: (drafts: StoredDraft[], recovered: boolean) => void;
  cacheScene: (scene: CachedScene) => void;
  cacheSceneSoon: () => void;
  saveDraftSoon: () => void;
  saveDraftNow: (leaving?: boolean) => void;
  sceneSaved: (revision: number) => void;
  forget: () => void;
  close: () => void;
};

export const freezeScene = (editorRef: MutableRefObject<any>): void => {
  const editor = editorRef.current;
  if (typeof editor?.getSceneElementsIncludingDeleted !== "function") return;
  const elements = editor.getSceneElementsIncludingDeleted();
  const appState = editor.getAppState();
  const files = editor.getFiles();
  Object.assign(editor, {
    getSceneElementsIncludingDeleted: () => elements,
    getAppState: () => appState,
    getFiles: () => files,
    updateScene: () => undefined,
    addFiles: () => undefined,
  });
};

const whenIdle = (work: () => void) => {
  if (typeof window.requestIdleCallback === "function") {
    window.requestIdleCallback(work, { timeout: 2000 });
  } else {
    window.setTimeout(work, 0);
  }
};

const createSceneStore = (
  userId: string,
  drawingId: string,
  refs: SceneStoreRefs,
): SceneStore & { update: (state: SceneState) => void } => {
  const sessionId = uuidv4();
  const sessionGeneration = getAuthSessionGeneration();
  let forgotten = false;
  let state: SceneState | null = null;
  let claimedDrafts: StoredDraft[] = [];
  let draftTimer: number | null = null;
  let cacheTimer: number | null = null;

  const canWrite = () =>
    !forgotten && sessionGeneration === getAuthSessionGeneration();

  const isDirty = () =>
    refs.localSceneRevision.current !== refs.savedSceneRevision.current;

  const captureDraft = (): SceneDraft | null => {
    const editor = refs.excalidrawAPI.current;
    if (!state?.canEdit || !editor || !isDirty()) return null;
    const { snapshot, prevented } = state.resolveSafeSnapshot(
      editor.getSceneElementsIncludingDeleted(),
    );
    if (
      prevented ||
      (refs.suspiciousBlankLoad.current && !hasRenderableElements(snapshot))
    )
      return null;
    const base = refs.sceneBase.current;
    const appState = getPersistedAppState(
      editor.getAppState() ?? refs.latestAppState.current,
    );
    const files = applyUploadedFileRefs(
      editor.getFiles() ?? {},
      refs.uploadedRefs.current,
    );
    const changes = base && diffElements(base, snapshot);
    return {
      baseVersion: base?.version ?? refs.currentDrawingVersion.current ?? 0,
      elements: changes?.upserts ?? [...snapshot],
      ...(!base || hasAppStateChanged(base, appState) ? { appState } : {}),
      files: base ? findMissingFiles(base, files) : files,
    };
  };

  const discardClaimedDrafts = () => {
    for (const draft of claimedDrafts.splice(0)) {
      void deleteDraft(userId, drawingId, draft.sessionId, draft.cursor);
    }
  };

  const saveDraftNow = (leaving = false) => {
    if (draftTimer !== null) window.clearTimeout(draftTimer);
    draftTimer = null;
    if (!canWrite()) return;
    const draft = captureDraft();
    if (!draft) return;
    const revision = refs.localSceneRevision.current;
    void writeDraft(userId, drawingId, sessionId, revision, draft, leaving);
  };

  const saveDraftSoon = () => {
    draftTimer ??= window.setTimeout(() => saveDraftNow(), DRAFT_INTERVAL_MS);
  };

  const cacheSceneNow = () => {
    if (cacheTimer !== null) window.clearTimeout(cacheTimer);
    cacheTimer = null;
    if (!canWrite()) return;
    const base = refs.sceneBase.current;
    const editor = refs.excalidrawAPI.current;
    if (
      !state ||
      !base ||
      !editor ||
      isDirty() ||
      base.version !== refs.currentDrawingVersion.current
    )
      return;
    const elements = editor.getSceneElementsIncludingDeleted();
    if (!hasSameElements(base, elements)) return;
    void writeCachedScene(userId, drawingId, {
      name: state.drawingName,
      version: base.version,
      elements,
      appState: JSON.parse(base.appState),
      files: base.files,
    });
  };

  const cacheSceneSoon = () => {
    cacheTimer ??= window.setTimeout(
      () => whenIdle(cacheSceneNow),
      CACHE_INTERVAL_MS,
    );
  };

  return {
    update: (next) => {
      state = next;
    },
    readScene: () => readCachedScene(userId, drawingId),
    readUnsavedDrafts: () => readDrafts(userId, drawingId),
    claimDrafts: (drafts, recovered) => {
      claimedDrafts = [...drafts];
      if (!recovered) discardClaimedDrafts();
    },
    cacheScene: (scene) =>
      whenIdle(() => {
        if (canWrite()) void writeCachedScene(userId, drawingId, scene, true);
      }),
    cacheSceneSoon,
    saveDraftSoon,
    saveDraftNow,
    sceneSaved: (revision) => {
      discardClaimedDrafts();
      void deleteDraft(userId, drawingId, sessionId, revision);
      if (isDirty()) saveDraftSoon();
      else cacheSceneSoon();
    },
    forget: () => {
      forgotten = true;
      void forgetCachedDrawing(userId, drawingId);
    },
    close: () => {
      saveDraftNow();
      cacheSceneNow();
    },
  };
};

export const useSceneStore = ({
  drawingId,
  drawingName,
  userId,
  canEdit,
  refs,
  resolveSafeSnapshot,
}: UseSceneStoreParams): SceneStore | undefined => {
  const store = useMemo(
    () =>
      userId && drawingId
        ? createSceneStore(userId, drawingId, refs)
        : undefined,
    [drawingId, refs, userId],
  );

  useLayoutEffect(() => {
    store?.update({ canEdit, drawingName, resolveSafeSnapshot });
  }, [canEdit, drawingName, resolveSafeSnapshot, store]);

  useEffect(() => {
    if (store) openSceneCache();
  }, [store]);

  useLayoutEffect(() => () => store?.close(), [store]);

  return store;
};
