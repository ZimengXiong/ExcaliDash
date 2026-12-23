import { API_URL, getCsrfHeader } from "../../api";

const KEEPALIVE_MAX_BYTES = 63 * 1024;

/**
 * Fire a best-effort scene save that survives page unload.
 *
 * The normal axios save pipeline cannot run reliably from a `pagehide`
 * handler (async interceptors, connection teardown), so we use `fetch` with
 * `keepalive: true`, which the browser guarantees to flush even as the
 * document is being discarded. `navigator.sendBeacon` can't be used here
 * because it cannot set the CSRF header nor issue a PUT.
 *
 * Returns true if the request was dispatched, false if it could not be.
 */
export const saveDrawingKeepalive = (
  drawingId: string,
  body: Record<string, unknown>,
  mode: "replace" | "patch" = "replace",
): boolean => {
  if (!drawingId || typeof fetch !== "function") return false;
  try {
    const json = JSON.stringify(body);
    if (new TextEncoder().encode(json).length > KEEPALIVE_MAX_BYTES) {
      return false;
    }
    const csrf = getCsrfHeader();
    const headers: Record<string, string> = {
      "Content-Type": "application/json",
    };
    if (csrf) headers[csrf.name] = csrf.token;
    const path = `${API_URL}/drawings/${drawingId}`;
    fetch(mode === "patch" ? `${path}/scene` : path, {
      method: mode === "patch" ? "PATCH" : "PUT",
      credentials: "include",
      keepalive: true,
      headers,
      body: json,
    }).catch(() => undefined);
    return true;
  } catch {
    return false;
  }
};
