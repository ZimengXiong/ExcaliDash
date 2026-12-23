import { getDrawing } from "../api";

type PendingDrawing = {
  request: ReturnType<typeof getDrawing>;
  controller: AbortController;
  speculative: boolean;
};

const STARTUP_PREFETCH_TTL_MS = 30_000;

const pendingDrawings = new Map<string, PendingDrawing>();
let generation = 0;

const requestDrawing = (
  id: string,
  signal?: AbortSignal,
  speculative = false,
) => {
  const started = generation;
  return getDrawing(id, {
    omitPreview: true,
    signal,
    ...(speculative ? { speculative } : {}),
  }).then((drawing) => {
    signal?.throwIfAborted();
    if (started !== generation) {
      throw new DOMException("The drawing session changed", "AbortError");
    }
    return drawing;
  });
};

export const loadDrawing = (id: string) => {
  const pending = pendingDrawings.get(id);
  if (!pending) return requestDrawing(id);
  if (!pending.speculative) return pending.request;
  pendingDrawings.delete(id);
  return pending.request.catch(() => requestDrawing(id));
};

// A card click can hand an in-flight request to the editor. Completed
// responses are removed so each subsequent open checks access again.
export const prefetchDrawing = (id: string, speculative = false) => {
  if (pendingDrawings.has(id)) return;
  const controller = new AbortController();
  const release = () => {
    if (pendingDrawings.get(id)?.controller === controller) {
      pendingDrawings.delete(id);
    }
  };
  const request = requestDrawing(id, controller.signal, speculative);
  pendingDrawings.set(id, { request, controller, speculative });
  request.then(() => {
    if (!speculative) release();
    else window.setTimeout(release, STARTUP_PREFETCH_TTL_MS);
  }, release);
};

export const invalidatePrefetchedDrawing = (id: string) => {
  pendingDrawings.get(id)?.controller.abort();
  pendingDrawings.delete(id);
};

export const clearDrawingPrefetchCache = () => {
  generation++;
  for (const id of pendingDrawings.keys()) invalidatePrefetchedDrawing(id);
};
