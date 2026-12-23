import type { MutableRefObject } from "react";
import * as api from "../../api";
import { sortByOrderKey } from "../../utils/orderKeys";
import {
  captureElementRevisions,
  reconcileElements,
  type CommittedScene,
} from "../../utils/sync";
import { createSceneBase, type SceneBase } from "./sceneBase";
import {
  filesNeedRehydration,
  rehydrateFilesFromUrls,
  withoutStoredSvgs,
} from "../../utils/rehydrateFiles";

type ReconcileRefs = {
  committedScene?: CommittedScene;
  currentDrawingVersion: MutableRefObject<number | null>;
  excalidrawAPI: MutableRefObject<any>;
  isSyncing: MutableRefObject<boolean>;
  latestElements: MutableRefObject<readonly any[]>;
  latestFiles: MutableRefObject<any>;
  lastSyncedFiles: MutableRefObject<Record<string, any>>;
  sceneBase?: MutableRefObject<SceneBase | null>;
};

/**
 * On a save version conflict, reload the authoritative server scene and merge
 * it with the local edits (reconcileElements + a files union) rather than
 * blindly re-sending stale state over a newer version — the old blind retry
 * could clobber another client's concurrent work. The merged scene is pushed
 * back into the live editor so what the user sees matches what gets saved.
 */
export const reloadAndReconcile = async (
  refs: ReconcileRefs,
  drawingId: string,
  localElements: readonly any[],
  localFiles: Record<string, any>,
  isCurrent: () => boolean = () => true,
): Promise<{
  elements: readonly any[];
  files: Record<string, any>;
  appState: Record<string, any>;
} | null> => {
  if (!isCurrent()) return null;
  const remote = await api.getDrawing(drawingId, { omitPreview: true });
  if (!isCurrent()) return null;
  const storedRemoteFiles =
    (remote.files as Record<string, any> | undefined) || {};
  const remoteFiles = filesNeedRehydration(storedRemoteFiles)
    ? await rehydrateFilesFromUrls(storedRemoteFiles)
    : storedRemoteFiles;
  if (!isCurrent()) return null;
  const editor = refs.excalidrawAPI.current;
  const liveElements =
    editor?.getSceneElementsIncludingDeleted?.() ?? refs.latestElements.current;
  const remoteElements = Array.isArray(remote.elements) ? remote.elements : [];
  const liveAppState = editor?.getAppState?.();
  const reconciled = reconcileElements(
    reconcileElements(localElements, liveElements),
    remoteElements,
    liveAppState,
    true,
  );
  refs.committedScene?.commit(
    remote.version,
    captureElementRevisions(remoteElements),
  );
  const keptElements =
    refs.committedScene?.withoutRemoved(reconciled, liveAppState) ?? reconciled;
  const mergedElements = sortByOrderKey(keptElements) ?? keptElements;
  const mergedFiles = {
    ...remoteFiles,
    ...localFiles,
    ...refs.latestFiles.current,
    ...editor?.getFiles?.(),
  };
  const remoteAppState =
    remote.appState && typeof remote.appState === "object"
      ? (remote.appState as Record<string, any>)
      : {};
  const syncedAppState: Record<string, any> = {};
  for (const key of [
    "viewBackgroundColor",
    "gridSize",
    "gridStep",
    "gridModeEnabled",
  ]) {
    if (key in remoteAppState) {
      syncedAppState[key] = remoteAppState[key];
    }
  }
  const mergedAppState = {
    ...(editor?.getAppState?.() || {}),
    ...syncedAppState,
  };
  refs.currentDrawingVersion.current = remote.version;
  if (refs.sceneBase) {
    refs.sceneBase.current = createSceneBase(
      remote.version,
      remoteElements,
      remoteAppState,
      storedRemoteFiles,
    );
  }
  if (editor) {
    refs.isSyncing.current = true;
    try {
      if (typeof editor.addFiles === "function") {
        editor.addFiles(Object.values(withoutStoredSvgs(mergedFiles)));
      }
      if (typeof editor.updateScene === "function") {
        editor.updateScene({
          elements: mergedElements,
          ...(Object.keys(syncedAppState).length > 0
            ? { appState: syncedAppState }
            : {}),
          captureUpdate: "NEVER",
        });
      }
    } finally {
      refs.isSyncing.current = false;
    }
  }
  refs.latestElements.current = mergedElements;
  refs.latestFiles.current = mergedFiles;
  refs.lastSyncedFiles.current = mergedFiles;
  return {
    elements: mergedElements,
    files: mergedFiles,
    appState: mergedAppState,
  };
};
