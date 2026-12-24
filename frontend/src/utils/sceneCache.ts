import { getAuthSessionGeneration } from "./authSession";

const DATABASE = "excalidash-scenes";
const DAY_MS = 24 * 60 * 60 * 1000;

type StoreName = "scenes" | "drafts";

const LIMITS: Record<
  StoreName,
  { rows: number; rowChars: number; totalChars: number; ageMs: number }
> = {
  scenes: {
    rows: 30,
    rowChars: 16 * 1024 * 1024,
    totalChars: 64 * 1024 * 1024,
    ageMs: 30 * DAY_MS,
  },
  drafts: {
    rows: 60,
    rowChars: 48 * 1024 * 1024,
    totalChars: 128 * 1024 * 1024,
    ageMs: 30 * DAY_MS,
  },
};

type StoredRow = {
  userId: string;
  drawingId: string;
  size: number;
  savedAt: number;
  payload: string;
};

type SceneRow = StoredRow & { version: number };

type DraftRow = StoredRow & { sessionId: string; cursor: number };

type SceneContent = {
  elements: any[];
  appState: Record<string, any>;
  files: Record<string, any>;
};

export type CachedScene = SceneContent & { name: string; version: number };

export type SceneDraft = {
  baseVersion: number;
  elements: any[];
  appState?: Record<string, any>;
  files: Record<string, any>;
};

export type StoredDraft = SceneDraft & { sessionId: string; cursor: number };

export const sceneCacheUserId = (
  user: { id: string; impersonatorId?: string } | null,
  authEnabled: boolean | null,
): string | null => {
  if (authEnabled === false) return "local";
  return user && !user.impersonatorId ? user.id : null;
};

let connection: Promise<IDBDatabase | null> | null = null;
let openDatabase: IDBDatabase | null = null;

const connect = (): Promise<IDBDatabase | null> => {
  connection ??= new Promise((resolve) => {
    try {
      const request = indexedDB.open(DATABASE, 1);
      request.onupgradeneeded = () => {
        const scenes = request.result.createObjectStore("scenes", {
          keyPath: ["userId", "drawingId"],
        });
        const drafts = request.result.createObjectStore("drafts", {
          keyPath: ["userId", "drawingId", "sessionId"],
        });
        for (const store of [scenes, drafts]) {
          store.createIndex("recency", ["savedAt", "size"]);
        }
      };
      request.onsuccess = () => {
        openDatabase = request.result;
        const forget = () => {
          openDatabase = null;
          connection = null;
        };
        request.result.onversionchange = () => {
          request.result.close();
          forget();
        };
        request.result.onclose = forget;
        resolve(request.result);
      };
      request.onerror = () => resolve(null);
      request.onblocked = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
  return connection;
};

export const openSceneCache = (): void => {
  void connect();
};

const settle = (transaction: IDBTransaction): Promise<void> =>
  new Promise((resolve) => {
    transaction.oncomplete = () => resolve();
    transaction.onerror = () => resolve();
    transaction.onabort = () => resolve();
  });

const run = async (
  stores: StoreName | StoreName[],
  mode: IDBTransactionMode,
  work: (transaction: IDBTransaction) => void,
): Promise<void> => {
  const database = await connect();
  if (!database) return;
  try {
    const transaction = database.transaction(stores, mode);
    work(transaction);
    await settle(transaction);
  } catch {
    return;
  }
};

const read = async <Row>(
  store: StoreName,
  query: IDBValidKey | IDBKeyRange,
): Promise<Row[]> => {
  let rows: Row[] = [];
  await run(store, "readonly", (transaction) => {
    const request = transaction.objectStore(store).getAll(query);
    request.onsuccess = () => {
      rows = request.result as Row[];
    };
  });
  return rows;
};

const drawingRange = (userId: string, drawingId: string) =>
  IDBKeyRange.bound([userId, drawingId], [userId, drawingId, []]);

const parsePayload = <Content>({
  payload,
}: {
  payload: string;
}): Content | null => {
  try {
    return JSON.parse(payload) as Content;
  } catch {
    return null;
  }
};

const isFresh = (store: StoreName, row: StoredRow) =>
  Date.now() - row.savedAt <= LIMITS[store].ageMs;

const prune = (transaction: IDBTransaction, name: StoreName) => {
  const { rows, totalChars, ageMs } = LIMITS[name];
  const store = transaction.objectStore(name);
  const oldest = Date.now() - ageMs;
  let count = 0;
  let total = 0;
  const cursor = store.index("recency").openKeyCursor(null, "prev");
  cursor.onsuccess = () => {
    const entry = cursor.result;
    if (!entry) return;
    const [savedAt, size] = entry.key as [number, number];
    count += 1;
    total += size;
    if (count > rows || total > totalChars || savedAt < oldest) {
      store.delete(entry.primaryKey);
    }
    entry.continue();
  };
};

export const readCachedScene = async (
  userId: string,
  drawingId: string,
): Promise<CachedScene | null> => {
  const [row] = await read<SceneRow>("scenes", [userId, drawingId]);
  if (!row || !isFresh("scenes", row)) return null;
  const content = parsePayload<Omit<CachedScene, "version">>(row);
  return content && Array.isArray(content.elements)
    ? { ...content, version: row.version }
    : null;
};

export const writeCachedScene = async (
  userId: string,
  drawingId: string,
  { version, ...content }: CachedScene,
  replaceNewer = false,
): Promise<void> => {
  const generation = getAuthSessionGeneration();
  const payload = JSON.stringify(content);
  if (payload.length > LIMITS.scenes.rowChars) {
    await run("scenes", "readwrite", (transaction) => {
      transaction.objectStore("scenes").delete([userId, drawingId]);
    });
    return;
  }
  await run("scenes", "readwrite", (transaction) => {
    if (generation !== getAuthSessionGeneration()) return;
    const store = transaction.objectStore("scenes");
    const current = store.get([userId, drawingId]);
    current.onsuccess = () => {
      const stored = current.result as SceneRow | undefined;
      if (!replaceNewer && stored && stored.version > version) return;
      store.put({
        userId,
        drawingId,
        version,
        payload,
        size: payload.length,
        savedAt: Date.now(),
      } satisfies SceneRow);
      prune(transaction, "scenes");
    };
  });
};

export const readDrafts = async (
  userId: string,
  drawingId: string,
): Promise<StoredDraft[]> => {
  const rows = await read<DraftRow>("drafts", drawingRange(userId, drawingId));
  return rows
    .filter((row) => isFresh("drafts", row))
    .sort((a, b) => a.savedAt - b.savedAt)
    .flatMap((row) => {
      const draft = parsePayload<SceneDraft>(row);
      return draft && Array.isArray(draft.elements)
        ? [{ ...draft, sessionId: row.sessionId, cursor: row.cursor }]
        : [];
    });
};

export const writeDraft = (
  userId: string,
  drawingId: string,
  sessionId: string,
  cursor: number,
  draft: SceneDraft,
  leaving = false,
): Promise<void> => {
  const payload = JSON.stringify(draft);
  if (payload.length > LIMITS.drafts.rowChars) return Promise.resolve();
  const generation = getAuthSessionGeneration();
  const write = (transaction: IDBTransaction) => {
    if (generation !== getAuthSessionGeneration()) return;
    transaction.objectStore("drafts").put({
      userId,
      drawingId,
      sessionId,
      cursor,
      payload,
      size: payload.length,
      savedAt: Date.now(),
    } satisfies DraftRow);
    if (leaving) transaction.commit();
    else prune(transaction, "drafts");
  };
  if (!openDatabase) return run("drafts", "readwrite", write);
  try {
    const transaction = openDatabase.transaction("drafts", "readwrite");
    write(transaction);
    return settle(transaction);
  } catch {
    return Promise.resolve();
  }
};

export const deleteDraft = (
  userId: string,
  drawingId: string,
  sessionId: string,
  cursor: number,
): Promise<void> =>
  run("drafts", "readwrite", (transaction) => {
    const store = transaction.objectStore("drafts");
    const key = [userId, drawingId, sessionId];
    const current = store.get(key);
    current.onsuccess = () => {
      const stored = current.result as DraftRow | undefined;
      if (stored && stored.cursor <= cursor) store.delete(key);
    };
  });

export const forgetCachedDrawing = (
  userId: string,
  drawingId: string,
): Promise<void> =>
  run(["scenes", "drafts"], "readwrite", (transaction) => {
    transaction.objectStore("scenes").delete([userId, drawingId]);
    transaction.objectStore("drafts").delete(drawingRange(userId, drawingId));
  });

export const clearSceneCache = (): Promise<void> =>
  run(["scenes", "drafts"], "readwrite", (transaction) => {
    transaction.objectStore("scenes").clear();
    transaction.objectStore("drafts").clear();
  });

export const retainSceneCacheFor = (userId: string): Promise<void> =>
  run(["scenes", "drafts"], "readwrite", (transaction) => {
    for (const name of ["scenes", "drafts"] as const) {
      const store = transaction.objectStore(name);
      store.delete(IDBKeyRange.upperBound([userId], true));
      store.delete(IDBKeyRange.lowerBound([userId, []]));
    }
  });
