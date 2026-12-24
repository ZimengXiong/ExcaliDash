import { randomBytes } from "node:crypto";
import type { Request, Response } from "express";
import ms, { type StringValue } from "ms";
import { config } from "../config";

export const ACCESS_TOKEN_COOKIE_NAME = "excalidash-access-token";
export const REFRESH_TOKEN_COOKIE_NAME = "excalidash-refresh-token";
const OIDC_ID_TOKEN_COOKIE_NAME = "excalidash-oidc-id-token";
const MAX_OIDC_ID_TOKENS = 10_000;
const oidcIdTokenStore = new Map<
  string,
  { idToken: string; expiresAt: number }
>();

const pruneOidcIdTokens = (now: number): void => {
  for (const [key, entry] of oidcIdTokenStore) {
    if (entry.expiresAt <= now) oidcIdTokenStore.delete(key);
  }
  while (oidcIdTokenStore.size >= MAX_OIDC_ID_TOKENS) {
    const oldest = oidcIdTokenStore.keys().next().value;
    if (!oldest) break;
    oidcIdTokenStore.delete(oldest);
  }
};

const DEFAULT_ACCESS_TTL_MS = 15 * 60 * 1000;
const DEFAULT_REFRESH_TTL_MS = 7 * 24 * 60 * 60 * 1000;

const parseDurationToMs = (value: string, fallbackMs: number): number => {
  const parsed = ms(value as StringValue);
  if (typeof parsed === "number" && Number.isFinite(parsed) && parsed > 0) {
    return parsed;
  }
  return fallbackMs;
};

const ACCESS_TOKEN_COOKIE_MAX_AGE_MS = parseDurationToMs(
  config.jwtAccessExpiresIn,
  DEFAULT_ACCESS_TTL_MS,
);
const REFRESH_TOKEN_COOKIE_MAX_AGE_MS = parseDurationToMs(
  config.jwtRefreshExpiresIn,
  DEFAULT_REFRESH_TTL_MS,
);

const canTrustProxyHeaders = (req: Request): boolean => {
  const trustProxy = req.app?.get?.("trust proxy");
  if (trustProxy === true) return true;
  if (typeof trustProxy === "number") return trustProxy > 0;
  if (typeof trustProxy === "function") return true;
  return false;
};

const requestUsesHttps = (req: Request): boolean => {
  if (req.secure) return true;
  if (!canTrustProxyHeaders(req)) return false;
  const forwardedProto = req.headers["x-forwarded-proto"];
  const raw = Array.isArray(forwardedProto)
    ? forwardedProto[0]
    : forwardedProto;
  const firstHop = String(raw || "")
    .split(",")[0]
    .trim()
    .toLowerCase();
  return firstHop === "https";
};

const shouldUseSecureCookies = (req: Request): boolean => requestUsesHttps(req);

const baseCookieOptions = (req: Request) => ({
  httpOnly: true,
  secure: shouldUseSecureCookies(req),
  sameSite: "lax" as const,
  path: "/",
});

export const setAuthCookies = (
  req: Request,
  res: Response,
  tokens: { accessToken: string; refreshToken: string },
): void => {
  res.cookie(ACCESS_TOKEN_COOKIE_NAME, tokens.accessToken, {
    ...baseCookieOptions(req),
    maxAge: ACCESS_TOKEN_COOKIE_MAX_AGE_MS,
  });
  res.cookie(REFRESH_TOKEN_COOKIE_NAME, tokens.refreshToken, {
    ...baseCookieOptions(req),
    maxAge: REFRESH_TOKEN_COOKIE_MAX_AGE_MS,
  });
};

export const setAccessTokenCookie = (
  req: Request,
  res: Response,
  accessToken: string,
): void => {
  res.cookie(ACCESS_TOKEN_COOKIE_NAME, accessToken, {
    ...baseCookieOptions(req),
    maxAge: ACCESS_TOKEN_COOKIE_MAX_AGE_MS,
  });
};

export const clearAuthCookies = (req: Request, res: Response): void => {
  const options = baseCookieOptions(req);
  res.clearCookie(ACCESS_TOKEN_COOKIE_NAME, options);
  res.clearCookie(REFRESH_TOKEN_COOKIE_NAME, options);
};

export const clearOidcIdTokenCookie = (req: Request, res: Response): void => {
  const existing = readCookie(req, OIDC_ID_TOKEN_COOKIE_NAME);
  if (existing) oidcIdTokenStore.delete(existing);
  res.clearCookie(OIDC_ID_TOKEN_COOKIE_NAME, baseCookieOptions(req));
};

export const setOidcIdTokenCookie = (
  req: Request,
  res: Response,
  idToken: string,
): void => {
  const existing = readCookie(req, OIDC_ID_TOKEN_COOKIE_NAME);
  if (existing) oidcIdTokenStore.delete(existing);
  const now = Date.now();
  pruneOidcIdTokens(now);
  const handle = randomBytes(32).toString("hex");
  oidcIdTokenStore.set(handle, {
    idToken,
    expiresAt: now + REFRESH_TOKEN_COOKIE_MAX_AGE_MS,
  });
  res.cookie(OIDC_ID_TOKEN_COOKIE_NAME, handle, {
    ...baseCookieOptions(req),
    maxAge: REFRESH_TOKEN_COOKIE_MAX_AGE_MS,
  });
};

export const parseCookieHeader = (
  cookieHeader: string | undefined,
): Record<string, string> => {
  if (!cookieHeader) return {};

  const cookies: Record<string, string> = {};
  for (const part of cookieHeader.split(";")) {
    const [rawKey, ...rawValueParts] = part.split("=");
    if (!rawKey || rawValueParts.length === 0) continue;
    const key = rawKey.trim();
    if (!key) continue;
    const rawValue = rawValueParts.join("=").trim();
    try {
      cookies[key] = decodeURIComponent(rawValue);
    } catch {
      cookies[key] = rawValue;
    }
  }
  return cookies;
};

export const readCookie = (req: Request, cookieName: string): string | null => {
  const cookies = parseCookieHeader(req.headers.cookie);
  const value = cookies[cookieName];
  if (!value || value.trim().length === 0) return null;
  return value;
};

export const readOidcIdToken = (req: Request): string | null => {
  const handle = readCookie(req, OIDC_ID_TOKEN_COOKIE_NAME);
  if (!handle) return null;
  const entry = oidcIdTokenStore.get(handle);
  if (!entry) return null;
  if (entry.expiresAt <= Date.now()) {
    oidcIdTokenStore.delete(handle);
    return null;
  }
  return entry.idToken;
};
