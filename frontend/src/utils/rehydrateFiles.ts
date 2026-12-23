import { blobToDataUrl } from "./dataUrls";

type ScheduleFileFetch = (
  fetchFile: () => Promise<string | null>,
) => Promise<string | null>;

/**
 * S3-mode file rehydration.
 *
 * In S3 storage mode a drawing's `files[fileId].dataURL` is not an inline
 * base64 `data:` URL but a stored reference — either a same-origin
 * `/api/files/<drawingId>/<fileId>` redirect endpoint or a public S3 URL.
 * Excalidraw can sometimes render a raster `<img>` from such a URL, but SVG
 * image elements fail to render and, more importantly, `exportToSvg` embeds
 * the bare reference as the `<image href>` so dashboard thumbnails lose every
 * image (the preview sanitizer drops non-`data:` hrefs).
 *
 * The fix is to fetch each referenced file and re-inline it as a base64
 * `data:` URL before the files reach Excalidraw — on scene load and on socket
 * file receipt. In non-S3 mode every dataURL is already a `data:` URL, so
 * {@link filesNeedRehydration} short-circuits and nothing is fetched.
 */

/**
 * A dataURL value that must be fetched and re-inlined: a non-empty string that
 * is not already an inline `data:` URL and points at our file endpoint or an
 * absolute http(s) URL (public S3).
 */
export const isRehydratableRef = (value: unknown): value is string =>
  typeof value === "string" &&
  value.length > 0 &&
  !value.startsWith("data:") &&
  (value.startsWith("/api/files/") || /^https?:\/\//i.test(value));

export const isStoredSvg = (file: any): boolean =>
  file?.mimeType === "image/svg+xml" && isRehydratableRef(file.dataURL);

export const withoutStoredSvgs = (
  files: Record<string, any> | null | undefined,
): Record<string, any> =>
  Object.fromEntries(
    Object.entries(files ?? {}).filter(([, file]) => !isStoredSvg(file)),
  );

export const filesNeedRehydration = (
  files: Record<string, any> | null | undefined,
): boolean => {
  if (!files || typeof files !== "object") return false;
  return Object.values(files).some((file) =>
    isRehydratableRef((file as any)?.dataURL),
  );
};

/**
 * Fetch a stored file reference and return it as a base64 `data:` URL, or null
 * on any failure (network error, non-2xx, unreadable body). Best-effort: a
 * failed fetch must leave the original reference untouched rather than blank
 * the image.
 */
const fetchAsDataUrl = async (
  url: string,
  mimeType: unknown,
  fallbackUrl?: string,
  signal?: AbortSignal,
): Promise<string | null> => {
  try {
    const options: RequestInit = { credentials: "same-origin" };
    if (signal) options.signal = signal;
    let response = await fetch(url, options);
    if (response.status === 404 && fallbackUrl) {
      response = await fetch(fallbackUrl, options);
    }
    if (!response.ok) return null;
    const blob = await response.blob();
    if (signal?.aborted) return null;
    // Supply a missing image Content-Type before encoding the data URL.
    if (
      !/^image\//i.test(blob.type) &&
      typeof mimeType === "string" &&
      /^image\//i.test(mimeType)
    ) {
      return await blobToDataUrl(blob.slice(0, blob.size, mimeType));
    }
    return await blobToDataUrl(blob);
  } catch {
    return null;
  }
};

/**
 * Return a copy of `files` with every stored reference re-inlined as a base64
 * `data:` URL. Files that are already inline, or whose fetch fails, are kept
 * verbatim. Returns the input unchanged when nothing needs rehydrating.
 *
 * This awaits every fetch before resolving — used by socket-receipt callers
 * that need the whole batch inlined before merging it into the scene. For the
 * scene-load path prefer {@link rehydrateFilesProgressive}, which paints first
 * and streams each file into the canvas as it lands.
 */
export const rehydrateFilesFromUrls = async (
  files: Record<string, any> | null | undefined,
  signal?: AbortSignal,
  scheduleFetch?: ScheduleFileFetch,
): Promise<Record<string, any>> => {
  if (!files || typeof files !== "object") return files ?? {};
  if (!filesNeedRehydration(files)) return files;

  const result: Record<string, any> = { ...files };
  await rehydrateFilesProgressive(
    files,
    (fileId, file) => {
      result[fileId] = file;
    },
    undefined,
    signal,
    scheduleFetch,
  );

  return result;
};

/**
 * Strict rehydration for portable .excalidraw downloads. Route managed files
 * through the authenticated same-origin endpoint (also avoiding public-S3
 * CORS requirements). HTTP(S) references may instead be unmanaged imported
 * images: when the endpoint returns 404, try their original URL. Reject the
 * export if any reference remains.
 */
export const rehydrateFilesForExport = async (
  files: Record<string, any> | null | undefined,
  drawingId: string,
): Promise<Record<string, any>> => {
  if (!files || typeof files !== "object") return {};

  const hydrated = { ...files };
  const entries = Object.entries(files).filter(([, file]) =>
    isRehydratableRef(file?.dataURL),
  );
  for (let i = 0; i < entries.length; i += REHYDRATE_CONCURRENCY) {
    await Promise.all(
      entries
        .slice(i, i + REHYDRATE_CONCURRENCY)
        .map(async ([fileId, file]) => {
          const originalUrl = file.dataURL as string;
          // No file-store metadata reaches the client for public S3 URLs.
          // Probe the managed endpoint first; only a missing file permits
          // fallback, never an auth/server/network failure. Explicit managed
          // /api/files references must stay on the authenticated endpoint.
          const fallbackUrl = /^https?:\/\//i.test(originalUrl)
            ? originalUrl
            : undefined;
          const dataURL = await fetchAsDataUrl(
            `/api/files/${encodeURIComponent(drawingId)}/${encodeURIComponent(fileId)}`,
            file.mimeType,
            fallbackUrl,
          );
          if (dataURL) hydrated[fileId] = { ...file, dataURL };
        }),
    );
  }
  const unresolved = Object.entries(hydrated)
    .filter(
      ([, file]) =>
        typeof file?.dataURL === "string" &&
        file.dataURL.length > 0 &&
        !file.dataURL.startsWith("data:"),
    )
    .map(([fileId]) => fileId);

  if (unresolved.length > 0) {
    throw new Error(
      `Could not bundle ${unresolved.length} drawing image(s): ${unresolved.join(", ")}`,
    );
  }
  return hydrated;
};

/**
 * Bound on concurrent file fetches — matches the ~6 parallel connections a
 * browser opens per origin so we saturate the pipe without head-of-line
 * blocking behind a single slow blob.
 */
const REHYDRATE_CONCURRENCY = 6;

/**
 * Progressive variant of {@link rehydrateFilesFromUrls}: instead of awaiting
 * the whole batch, it fetches each stored reference with bounded concurrency
 * and invokes `onFileReady(fileId, hydratedFile)` the moment that file lands.
 * This lets the scene paint immediately and stream images into the canvas one
 * by one.
 *
 * - Inline (`data:`) entries are skipped — they already render.
 * - A raster file whose fetch fails is dropped silently (no callback), leaving the
 *   original reference on the canvas rather than blanking the image.
 * - `isCancelled` is polled before dispatching each fetch and again before
 *   each callback, so a stale load aborts without touching the new scene.
 */
export const rehydrateFilesProgressive = async (
  files: Record<string, any> | null | undefined,
  onFileReady: (fileId: string, file: Record<string, any>) => void,
  isCancelled?: () => boolean,
  signal?: AbortSignal,
  scheduleFetch?: ScheduleFileFetch,
): Promise<void> => {
  if (!files || typeof files !== "object") return;
  const entries = Object.entries(files).filter(([, file]) =>
    isRehydratableRef((file as any)?.dataURL),
  );
  if (entries.length === 0) return;

  let cursor = 0;
  const worker = async () => {
    while (cursor < entries.length) {
      if (signal?.aborted || isCancelled?.()) return;
      const [fileId, file] = entries[cursor++];
      const fetchFile = () =>
        fetchAsDataUrl(file.dataURL, file.mimeType, undefined, signal);
      const dataURL = await (scheduleFetch
        ? scheduleFetch(fetchFile)
        : fetchFile());
      if (signal?.aborted || isCancelled?.()) return;
      if (dataURL) {
        onFileReady(fileId, { ...(file as any), dataURL });
      } else if (isStoredSvg(file)) {
        onFileReady(fileId, file);
      }
    }
  };

  const workerCount = Math.min(REHYDRATE_CONCURRENCY, entries.length);
  await Promise.all(Array.from({ length: workerCount }, () => worker()));
};
