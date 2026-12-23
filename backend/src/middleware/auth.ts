import { Request, Response, NextFunction } from "express";
import jwt from "jsonwebtoken";
import { config } from "../config";
import { PrismaClient } from "../generated/client";
import { prisma as defaultPrisma } from "../db/prisma";
import { createAuthModeService, type AuthModeService } from "../auth/authMode";
import {
  ACCESS_TOKEN_COOKIE_NAME,
  REFRESH_TOKEN_COOKIE_NAME,
  readCookie,
} from "../auth/cookies";
import {
  authenticateApiKey as authenticateApiKeyWithPrisma,
  isApiKeyToken,
} from "../auth/apiKeys";
declare global {
  namespace Express {
    interface Request {
      user?: {
        id: string;
        username?: string | null;
        email: string;
        name: string;
        role: string;
        mustResetPassword?: boolean;
        impersonatorId?: string;
        authCredentialType?: "jwt" | "apiKey" | "bootstrap";
      };
      principal?: { kind: "user"; userId: string };
      authError?: { code: "INVALID_ACCESS_TOKEN" | "ACCESS_TOKEN_MISSING" };
    }
  }
}
interface JwtPayload {
  userId: string;
  email: string;
  type: "access" | "refresh";
  impersonatorId?: string;
  authProvider?: "local" | "oidc";
  oidcGroups?: string[];
}
const isStringArray = (value: unknown): value is string[] =>
  Array.isArray(value) && value.every((entry) => typeof entry === "string");
const isJwtPayload = (decoded: unknown): decoded is JwtPayload => {
  if (typeof decoded !== "object" || decoded === null) {
    return false;
  }
  const payload = decoded as Record<string, unknown>;
  const impersonatorOk =
    typeof payload.impersonatorId === "undefined" ||
    typeof payload.impersonatorId === "string";
  const authProviderOk =
    typeof payload.authProvider === "undefined" ||
    payload.authProvider === "local" ||
    payload.authProvider === "oidc";
  const oidcGroupsOk =
    typeof payload.oidcGroups === "undefined" ||
    isStringArray(payload.oidcGroups);
  return (
    typeof payload.userId === "string" &&
    typeof payload.email === "string" &&
    (payload.type === "access" || payload.type === "refresh") &&
    impersonatorOk &&
    authProviderOk &&
    oidcGroupsOk
  );
};
const extractToken = (
  req: Request,
): { token: string; source: "bearer" | "cookie" } | null => {
  const authHeader = req.headers.authorization;
  if (authHeader && typeof authHeader === "string") {
    const parts = authHeader.split(" ");
    if (parts.length === 2 && parts[0] === "Bearer") {
      return parts[1] ? { token: parts[1], source: "bearer" } : null;
    }
  }
  const cookieToken = readCookie(req, ACCESS_TOKEN_COOKIE_NAME);
  return cookieToken ? { token: cookieToken, source: "cookie" } : null;
};
const hasRefreshTokenCookie = (req: Request): boolean =>
  readCookie(req, REFRESH_TOKEN_COOKIE_NAME) !== null;
const verifyToken = (token: string): JwtPayload | null => {
  try {
    const decoded = jwt.verify(token, config.jwtSecret);
    if (!isJwtPayload(decoded)) {
      return null;
    }
    if (decoded.type !== "access") {
      return null;
    }
    return decoded;
  } catch {
    return null;
  }
};
const normalizeRequestPath = (req: Request): string => {
  const raw = (req.originalUrl || req.url || "").split("?")[0] || "";
  return raw.replace(/^\/api(?=\/)/, "");
};
const isAllowedWhileMustResetPassword = (req: Request): boolean => {
  const path = normalizeRequestPath(req);
  if (req.method === "GET" && path === "/auth/me") return true;
  if (req.method === "POST" && path === "/auth/change-password") return true;
  if (req.method === "POST" && path === "/auth/must-reset-password")
    return true;
  if (req.method === "GET" && path === "/auth/status") return true;
  if (req.method === "POST" && path === "/auth/logout") return true;
  return false;
};
const getApiKeyRouteResource = (
  req: Request,
): "drawings" | "collections" | null => {
  const path = normalizeRequestPath(req);
  const segments = path.split("/").filter(Boolean);
  const method = req.method;
  if (segments[0] === "drawings") {
    if (segments.length === 1 && ["GET", "HEAD", "POST"].includes(method)) {
      return "drawings";
    }
    if (
      segments.length === 2 &&
      segments[1] !== "shared" &&
      ["GET", "HEAD", "PUT", "DELETE"].includes(method)
    ) {
      return "drawings";
    }
    return null;
  }
  if (segments[0] === "collections") {
    if (segments.length === 1 && ["GET", "HEAD", "POST"].includes(method)) {
      return "collections";
    }
    if (segments.length === 2 && ["PUT", "DELETE"].includes(method)) {
      return "collections";
    }
    return null;
  }
  if (
    segments[0] === "files" &&
    segments.length === 3 &&
    ["GET", "HEAD"].includes(method)
  ) {
    return "drawings";
  }
  return null;
};
const getRequiredApiKeyScope = (req: Request): string | null => {
  const resource = getApiKeyRouteResource(req);
  if (!resource) return null;
  const access =
    req.method === "GET" || req.method === "HEAD" ? "read" : "write";
  return `${resource}:${access}`;
};

type AuthFailure = {
  status: number;
  code?: "MUST_RESET_PASSWORD";
  error: string;
  message: string;
  authError?: NonNullable<Request["authError"]>;
};
type ResolvedCredential =
  { user: NonNullable<Request["user"]> } | { failure: AuthFailure };

const unauthorized = (
  message: string,
  authError?: AuthFailure["authError"],
): ResolvedCredential => ({
  failure: { status: 401, error: "Unauthorized", message, authError },
});
const forbiddenApiKey = (message: string): ResolvedCredential => ({
  failure: {
    status: 403,
    error: "Forbidden",
    message,
    authError: { code: "INVALID_ACCESS_TOKEN" },
  },
});
const serverFailure = (
  message: string,
  authError?: AuthFailure["authError"],
): ResolvedCredential => ({
  failure: { status: 500, error: "Internal server error", message, authError },
});
const sendAuthFailure = (
  res: Response,
  { status, error, code, message }: AuthFailure,
): void => {
  res.status(status).json({ error, ...(code ? { code } : {}), message });
};
export type AuthMiddlewareDeps = {
  prisma: PrismaClient;
  authModeService: AuthModeService;
};
export const createAuthMiddleware = ({
  prisma,
  authModeService,
}: AuthMiddlewareDeps) => {
  const configuredOidcAdminGroups = new Set(config.oidc.adminGroups);
  const normalizeGroups = (groups: string[] | undefined): string[] =>
    Array.from(
      new Set(
        (groups ?? [])
          .map((group) => group.trim())
          .filter((group) => group.length > 0),
      ),
    );
  const findActiveUser = (userId: string) =>
    prisma.user.findUnique({
      where: { id: userId },
      select: {
        id: true,
        username: true,
        email: true,
        name: true,
        role: true,
        mustResetPassword: true,
        isActive: true,
      },
    });
  const authenticateApiKey = (token: string) =>
    authenticateApiKeyWithPrisma(prisma, token);
  const shouldReconcileOidcRole = async (
    payload: JwtPayload,
    userId: string,
  ): Promise<boolean> => {
    if (configuredOidcAdminGroups.size === 0) return false;
    if (payload.impersonatorId) return false;
    if (payload.authProvider === "oidc") return true;
    const linkedOidcIdentity = await prisma.authIdentity.findUnique({
      where: { provider_userId: { provider: "oidc", userId } },
      select: { id: true },
    });
    return Boolean(linkedOidcIdentity);
  };
  const reconcileRoleFromOidcGroups = async (
    payload: JwtPayload,
    user: {
      id: string;
      username: string | null;
      email: string;
      name: string;
      role: string;
      mustResetPassword: boolean;
      isActive: boolean;
    },
  ) => {
    if (!(await shouldReconcileOidcRole(payload, user.id))) {
      return user;
    }
    const oidcGroups = normalizeGroups(payload.oidcGroups);
    const shouldBeAdmin = oidcGroups.some((group) =>
      configuredOidcAdminGroups.has(group),
    );
    const expectedRole = shouldBeAdmin ? "ADMIN" : "USER";
    if (user.role === expectedRole) {
      return user;
    }
    return prisma.user.update({
      where: { id: user.id },
      data: { role: expectedRole },
      select: {
        id: true,
        username: true,
        email: true,
        name: true,
        role: true,
        mustResetPassword: true,
        isActive: true,
      },
    });
  };
  const toRequestUser = (
    user: {
      id: string;
      username: string | null;
      email: string;
      name: string;
      role: string;
      mustResetPassword: boolean;
    },
    authCredentialType: "jwt" | "apiKey" | "bootstrap",
  ): NonNullable<Request["user"]> => ({
    id: user.id,
    username: user.username,
    email: user.email,
    name: user.name,
    role: user.role,
    mustResetPassword: user.mustResetPassword,
    authCredentialType,
  });
  const resolveApiKey = async (
    req: Request,
    token: string,
  ): Promise<ResolvedCredential> => {
    try {
      const result = await authenticateApiKey(token);
      if (!result) {
        return unauthorized("Invalid or revoked API key", {
          code: "INVALID_ACCESS_TOKEN",
        });
      }
      // Legacy drawing-scoped keys must never gain account-wide access.
      if (result.drawingId) {
        return forbiddenApiKey(
          "Drawing-scoped tokens are not supported in this release",
        );
      }
      const requiredScope = getRequiredApiKeyScope(req);
      if (!requiredScope || !result.scopes.includes(requiredScope)) {
        return forbiddenApiKey("API key is not authorized for this route");
      }
      return { user: toRequestUser(result.user, "apiKey") };
    } catch (error) {
      console.error("Error verifying API key:", error);
      return serverFailure("Failed to verify API key", {
        code: "INVALID_ACCESS_TOKEN",
      });
    }
  };
  const resolveJwt = async (token: string): Promise<ResolvedCredential> => {
    const payload = verifyToken(token);
    if (!payload) {
      return unauthorized("Invalid or expired token", {
        code: "INVALID_ACCESS_TOKEN",
      });
    }
    try {
      const user = await findActiveUser(payload.userId);
      if (!user || !user.isActive) {
        return unauthorized("User account not found or inactive");
      }
      const resolvedUser = await reconcileRoleFromOidcGroups(payload, user);
      return {
        user: {
          ...toRequestUser(resolvedUser, "jwt"),
          impersonatorId: payload.impersonatorId,
        },
      };
    } catch (error) {
      console.error("Error verifying user:", error);
      return serverFailure("Failed to verify user");
    }
  };
  const resolveCredential = async (
    req: Request,
  ): Promise<ResolvedCredential> => {
    try {
      if (!(await authModeService.getAuthEnabled())) {
        const user = await authModeService.getBootstrapActingUser();
        return { user: toRequestUser(user, "bootstrap") };
      }
    } catch (error) {
      console.error("Error reading auth mode:", error);
      return serverFailure("Failed to read authentication mode");
    }
    const extracted = extractToken(req);
    if (!extracted) {
      return unauthorized(
        "Authentication token required",
        hasRefreshTokenCookie(req)
          ? { code: "ACCESS_TOKEN_MISSING" }
          : undefined,
      );
    }
    const resolved =
      extracted.source === "bearer" && isApiKeyToken(extracted.token)
        ? await resolveApiKey(req, extracted.token)
        : await resolveJwt(extracted.token);
    if (
      "user" in resolved &&
      resolved.user.mustResetPassword &&
      !isAllowedWhileMustResetPassword(req)
    ) {
      return {
        failure: {
          status: 403,
          error: "Forbidden",
          code: "MUST_RESET_PASSWORD",
          message: "You must reset your password before using the app",
        },
      };
    }
    return resolved;
  };
  const attachUser = (
    req: Request,
    user: NonNullable<Request["user"]>,
  ): void => {
    req.user = user;
    req.principal = { kind: "user", userId: user.id };
  };
  const requireAuth = async (
    req: Request,
    res: Response,
    next: NextFunction,
  ): Promise<void> => {
    const resolved = await resolveCredential(req);
    if ("failure" in resolved) {
      sendAuthFailure(res, resolved.failure);
      return;
    }
    attachUser(req, resolved.user);
    next();
  };
  const optionalAuth = async (
    req: Request,
    res: Response,
    next: NextFunction,
  ): Promise<void> => {
    const resolved = await resolveCredential(req);
    if ("user" in resolved) {
      attachUser(req, resolved.user);
    } else if (resolved.failure.code === "MUST_RESET_PASSWORD") {
      sendAuthFailure(res, resolved.failure);
      return;
    } else if (resolved.failure.authError) {
      req.authError = resolved.failure.authError;
    }
    next();
  };
  return { requireAuth, optionalAuth };
};
const defaultAuthModeService = createAuthModeService(defaultPrisma);
const defaultAuthMiddleware = createAuthMiddleware({
  prisma: defaultPrisma,
  authModeService: defaultAuthModeService,
});
export const authModeService = defaultAuthModeService;
export const requireAuth = defaultAuthMiddleware.requireAuth;
export const optionalAuth = defaultAuthMiddleware.optionalAuth;
