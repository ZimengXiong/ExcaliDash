export type SceneElement = Record<string, unknown> & { id: string };

export type SceneMove = [id: string, after: string | null];

export type SceneChanges = {
  upserts: SceneElement[];
  removedIds: string[];
  moves?: SceneMove[];
};

export type SceneCheck = { count: number; versions: number };

const isSameJson = (a: unknown, b: unknown): boolean => {
  if (a === b) return true;
  if (typeof a !== "object" || typeof b !== "object" || !a || !b) return false;
  if (Array.isArray(a)) {
    return (
      Array.isArray(b) &&
      a.length === b.length &&
      a.every((value, index) => isSameJson(value, b[index]))
    );
  }
  if (Array.isArray(b)) return false;
  const left = a as Record<string, unknown>;
  const right = b as Record<string, unknown>;
  const keys = Object.keys(left);
  return (
    keys.length === Object.keys(right).length &&
    keys.every(
      (key) => Object.hasOwn(right, key) && isSameJson(left[key], right[key]),
    )
  );
};

const indexById = (
  elements: readonly unknown[],
): Map<string, SceneElement> | null => {
  const byId = new Map<string, SceneElement>();
  for (const element of elements) {
    const id = (element as { id?: unknown } | null)?.id;
    if (typeof id !== "string" || id.length === 0 || byId.has(id)) return null;
    byId.set(id, element as SceneElement);
  }
  return byId;
};

const applyMoves = (
  elements: ReadonlyMap<string, SceneElement>,
  moves: readonly SceneMove[],
): SceneElement[] | null => {
  const moving = new Set(moves.map(([id]) => id));
  if (moving.size !== moves.length) return null;
  const next = new Map<string | null, string | null>();
  let tail: string | null = null;
  for (const id of elements.keys()) {
    if (moving.has(id)) continue;
    next.set(tail, id);
    tail = id;
  }
  next.set(tail, null);
  for (const [id, after] of moves) {
    const following = next.get(after);
    if (!elements.has(id) || following === undefined) return null;
    next.set(id, following);
    next.set(after, id);
  }
  const ordered: SceneElement[] = [];
  for (let id = next.get(null); id; id = next.get(id)) {
    ordered.push(elements.get(id)!);
  }
  return ordered;
};

export const applySceneChanges = (
  base: readonly unknown[],
  { upserts, removedIds, moves }: SceneChanges,
): SceneElement[] | null => {
  const merged = indexById(base);
  const changed = indexById(upserts);
  if (!merged || !changed) return null;
  for (const id of removedIds) {
    if (changed.has(id) || !merged.delete(id)) return null;
  }
  for (const [id, element] of changed) merged.set(id, element);
  return moves?.length ? applyMoves(merged, moves) : [...merged.values()];
};

export const diffElements = (
  previous: readonly unknown[],
  next: readonly unknown[],
): SceneChanges | null => {
  const before = indexById(previous);
  const after = indexById(next);
  if (!before || !after) return null;
  const upserts: SceneElement[] = [];
  for (const [id, element] of after) {
    if (!isSameJson(before.get(id), element)) upserts.push(element);
  }
  const removedIds = [...before.keys()].filter((id) => !after.has(id));
  for (const id of removedIds) before.delete(id);
  for (const element of upserts) before.set(element.id, element);
  const order = before.keys();
  for (const id of after.keys()) {
    if (order.next().value !== id) return null;
  }
  return { upserts, removedIds };
};

export const diffFiles = (
  previous: Record<string, unknown>,
  next: Record<string, unknown>,
): Record<string, unknown> =>
  Object.fromEntries(
    Object.entries(next).filter(
      ([id, file]) => !isSameJson(previous[id], file),
    ),
  );

export const matchesSceneCheck = (
  elements: readonly SceneElement[],
  check: SceneCheck | undefined,
): boolean => {
  if (!check) return true;
  if (elements.length !== check.count) return false;
  let versions = 0;
  for (const { version } of elements) {
    if (typeof version === "number") versions += version;
  }
  return versions === check.versions;
};
