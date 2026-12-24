import type { ScenePatch } from "../../api/drawings";
import { BOARD_DEFAULT_STYLE_KEY } from "../../utils/defaultElementStyle";
import {
  matchesElementContent,
  snapshotElementContent,
} from "../../utils/sync";
import { getPersistedAppState } from "./shared";

type ElementRevision = {
  version: number;
  versionNonce: number;
  updated: number;
  index: unknown;
  content: ReturnType<typeof snapshotElementContent>;
};

export type SceneBase = {
  version: number;
  elements: Map<string, ElementRevision>;
  appState: string;
  files: Record<string, any>;
};

export type SceneChanges = {
  upserts: any[];
  removedIds: string[];
  moves?: [id: string, after: string | null][];
};

export type SceneDelta = SceneChanges & {
  drawingId: string;
  baseVersion: number;
  version: number;
  appState?: Record<string, any>;
  files?: Record<string, any>;
};

const MAX_PATCH_RATIO = 0.5;

const reviseElement = (element: any): ElementRevision => ({
  version: element.version ?? 0,
  versionNonce: element.versionNonce ?? 0,
  updated: Number(element.updated) || 0,
  index: element.index ?? null,
  content: snapshotElementContent(element),
});

export const matchesRevision = (
  revision: ElementRevision | undefined,
  element: any,
): boolean =>
  revision !== undefined &&
  revision.version === (element.version ?? 0) &&
  revision.versionNonce === (element.versionNonce ?? 0) &&
  revision.updated === (Number(element.updated) || 0) &&
  revision.index === (element.index ?? null) &&
  matchesElementContent(revision.content, element);

const serializeAppState = (appState: unknown): string =>
  JSON.stringify(
    getPersistedAppState(appState as Record<string, any> | null | undefined),
  );

const withContent = (
  files: Record<string, any> | null | undefined,
): Record<string, any> =>
  Object.fromEntries(
    Object.entries(files ?? {}).filter(
      ([, file]) => typeof file?.dataURL === "string" && file.dataURL,
    ),
  );

export const toStoredFiles = (
  drawingId: string,
  files: Record<string, any> | null | undefined,
): Record<string, any> =>
  Object.fromEntries(
    Object.entries(withContent(files)).map(([id, file]) => [
      id,
      file.dataURL.startsWith("data:")
        ? { ...file, dataURL: `/api/files/${drawingId}/${id}` }
        : file,
    ]),
  );

export const createSceneBase = (
  version: number,
  elements: readonly any[],
  appState: unknown,
  files: Record<string, any> | null | undefined,
): SceneBase | null => {
  const revisions = new Map<string, ElementRevision>();
  for (const element of elements) {
    const id = element?.id;
    if (typeof id !== "string" || id.length === 0 || revisions.has(id))
      return null;
    revisions.set(id, reviseElement(element));
  }
  return {
    version,
    elements: revisions,
    appState: serializeAppState(appState),
    files: withContent(files),
  };
};

const longestIncreasingRun = (values: readonly number[]): Set<number> => {
  const tails: number[] = [];
  const previous = new Array<number>(values.length);
  for (let i = 0; i < values.length; i++) {
    let low = 0;
    let high = tails.length;
    while (low < high) {
      const middle = (low + high) >> 1;
      if (values[tails[middle]] < values[i]) low = middle + 1;
      else high = middle;
    }
    previous[i] = low > 0 ? tails[low - 1] : -1;
    tails[low] = i;
  }
  const run = new Set<number>();
  for (let i = tails.at(-1) ?? -1; i >= 0; i = previous[i]) run.add(values[i]);
  return run;
};

const findMoves = (
  current: readonly string[],
  target: readonly string[],
): SceneChanges["moves"] => {
  if (current.every((id, index) => id === target[index])) return undefined;
  const positions = new Map(target.map((id, index) => [id, index]));
  const settled = longestIncreasingRun(current.map((id) => positions.get(id)!));
  return target.flatMap((id, index) =>
    settled.has(index)
      ? []
      : [[id, index > 0 ? target[index - 1] : null] as [string, string | null]],
  );
};

export const diffElements = (
  base: SceneBase,
  elements: readonly any[],
): SceneChanges | null => {
  const target = new Set<string>();
  const upserts: any[] = [];
  for (const element of elements) {
    const id = element?.id;
    if (typeof id !== "string" || id.length === 0 || target.has(id))
      return null;
    target.add(id);
    if (!matchesRevision(base.elements.get(id), element)) upserts.push(element);
  }
  const removedIds: string[] = [];
  const current: string[] = [];
  for (const id of base.elements.keys()) {
    (target.has(id) ? current : removedIds).push(id);
  }
  for (const { id } of upserts) {
    if (!base.elements.has(id)) current.push(id);
  }
  const moves = findMoves(current, [...target]);
  return { upserts, removedIds, ...(moves ? { moves } : {}) };
};

export const hasSameElements = (
  base: SceneBase,
  elements: readonly any[],
): boolean => {
  const changes = diffElements(base, elements);
  return (
    changes !== null &&
    !changes.moves &&
    changes.upserts.length + changes.removedIds.length === 0
  );
};

const orderRevisions = (
  revisions: Map<string, ElementRevision>,
  moves: NonNullable<SceneChanges["moves"]>,
): Map<string, ElementRevision> | null => {
  const moving = new Set(moves.map(([id]) => id));
  const next = new Map<string | null, string | null>();
  let tail: string | null = null;
  for (const id of revisions.keys()) {
    if (moving.has(id)) continue;
    next.set(tail, id);
    tail = id;
  }
  next.set(tail, null);
  for (const [id, after] of moves) {
    const following = next.get(after);
    if (!revisions.has(id) || following === undefined) return null;
    next.set(id, following);
    next.set(after, id);
  }
  const ordered = new Map<string, ElementRevision>();
  for (let id = next.get(null); id; id = next.get(id)) {
    ordered.set(id, revisions.get(id)!);
  }
  return ordered.size === revisions.size ? ordered : null;
};

type RevisedChanges = Omit<SceneChanges, "upserts"> & {
  revisions: [id: string, revision: ElementRevision][];
  appState?: string;
  files: Record<string, any>;
};

const reviseChanges = (
  { upserts, removedIds, moves }: SceneChanges,
  appState: unknown,
  files: Record<string, any> | null | undefined,
): RevisedChanges => ({
  removedIds,
  moves,
  revisions: upserts.map((element) => [element.id, reviseElement(element)]),
  ...(appState === undefined ? {} : { appState: serializeAppState(appState) }),
  files: withContent(files),
});

const advance = (
  base: SceneBase,
  version: number,
  changes: RevisedChanges,
): SceneBase | null => {
  const revisions = new Map(base.elements);
  for (const id of changes.removedIds) revisions.delete(id);
  for (const [id, revision] of changes.revisions) revisions.set(id, revision);
  const elements = changes.moves?.length
    ? orderRevisions(revisions, changes.moves)
    : revisions;
  return (
    elements && {
      version,
      elements,
      appState: changes.appState ?? base.appState,
      files: { ...base.files, ...changes.files },
    }
  );
};

export const prepareRemoteDelta = (delta: SceneDelta) => {
  const changes = reviseChanges(delta, delta.appState, delta.files);
  return (base: SceneBase | null): SceneBase | null =>
    base?.version === delta.baseVersion
      ? advance(base, delta.version, changes)
      : null;
};

export type PreparedPatch = {
  patch: ScenePatch;
  commit: (version: number) => SceneBase | null;
};

export const findMissingFiles = (
  base: SceneBase,
  files: Record<string, any> | null | undefined,
): Record<string, any> =>
  Object.fromEntries(
    Object.entries(withContent(files)).filter(
      ([id]) => !Object.hasOwn(base.files, id),
    ),
  );

export const hasAppStateChanged = (
  base: SceneBase,
  appState: unknown,
): boolean => serializeAppState(appState) !== base.appState;

export const matchesScene = (
  base: SceneBase | null,
  scene: {
    version: number;
    elements: readonly any[];
    appState: Record<string, any>;
    files: Record<string, any>;
  },
): boolean =>
  base !== null &&
  base.version === scene.version &&
  hasSameElements(base, scene.elements) &&
  !hasAppStateChanged(base, scene.appState) &&
  Object.keys(base.files).every((id) => Object.hasOwn(scene.files ?? {}, id));

export const prepareScenePatch = (
  drawingId: string,
  base: SceneBase,
  elements: readonly any[],
  appState: Record<string, any>,
  files: Record<string, any>,
): PreparedPatch | null => {
  const changes = diffElements(base, elements);
  if (
    !changes ||
    changes.upserts.length + changes.removedIds.length >
      elements.length * MAX_PATCH_RATIO
  )
    return null;
  const appStateChanged =
    BOARD_DEFAULT_STYLE_KEY in appState || hasAppStateChanged(base, appState);
  const missingFiles = findMissingFiles(base, files);
  const hasMissingFiles = Object.keys(missingFiles).length > 0;
  const revised = reviseChanges(
    changes,
    appStateChanged ? appState : undefined,
    toStoredFiles(drawingId, missingFiles),
  );
  return {
    patch: {
      baseVersion: base.version,
      ...changes,
      ...(appStateChanged ? { appState } : {}),
      ...(hasMissingFiles ? { files: missingFiles } : {}),
      check: {
        count: elements.length,
        versions: elements.reduce(
          (sum, { version }) =>
            typeof version === "number" ? sum + version : sum,
          0,
        ),
      },
    },
    commit: (version) => advance(base, version, revised),
  };
};
