import { Request, Response } from "express";
import { z } from "zod";
import { logAuditEvent } from "../utils/audit";
import { userPreferencesSchema } from "./schemas";
import type { RegisterAccountRoutesDeps } from "./accountRoutes";

export const registerAccountPreferencesRoutes = (
  deps: RegisterAccountRoutesDeps,
) => {
  const { router, prisma, requireAuth, config, requireCsrf } = deps;
  const fields = new Map<string, z.ZodType>(
    Object.entries(userPreferencesSchema.shape),
  );
  const parseStoredPreferences = (
    raw: string | null | undefined,
  ): Record<string, unknown> => {
    if (!raw) return {};
    try {
      const stored = z.record(z.string(), z.unknown()).parse(JSON.parse(raw));
      return Object.fromEntries(
        Object.entries(stored).filter(
          ([key, value]) => fields.get(key)?.safeParse(value).success ?? true,
        ),
      );
    } catch {
      return {};
    }
  };

  router.get(
    "/preferences",
    requireAuth,
    async (req: Request, res: Response) => {
      try {
        if (!req.user) {
          return res
            .status(401)
            .json({ error: "Unauthorized", message: "User not authenticated" });
        }

        const user = await prisma.user.findUnique({
          where: { id: req.user.id },
          select: { preferences: true },
        });
        if (!user) {
          return res
            .status(404)
            .json({ error: "Not found", message: "User not found" });
        }

        return res.json({
          preferences: parseStoredPreferences(user.preferences),
        });
      } catch (error) {
        console.error("Get preferences error:", error);
        return res.status(500).json({
          error: "Internal server error",
          message: "Failed to load preferences",
        });
      }
    },
  );

  router.put(
    "/preferences",
    requireAuth,
    async (req: Request, res: Response) => {
      try {
        if (!requireCsrf(req, res)) return;
        if (!req.user) {
          return res
            .status(401)
            .json({ error: "Unauthorized", message: "User not authenticated" });
        }
        if (req.user.impersonatorId) {
          return res.status(403).json({
            error: "Forbidden",
            message: "Preference updates are not allowed while impersonating",
          });
        }

        const parsed = userPreferencesSchema.partial().safeParse(req.body);
        if (!parsed.success) {
          return res.status(400).json({
            error: "Validation error",
            message: "Invalid preferences",
          });
        }

        const existing = await prisma.user.findUnique({
          where: { id: req.user.id },
          select: { preferences: true },
        });
        if (!existing) {
          return res
            .status(404)
            .json({ error: "Not found", message: "User not found" });
        }

        const preferences = {
          ...parseStoredPreferences(existing.preferences),
          ...parsed.data,
        };
        await prisma.user.update({
          where: { id: req.user.id },
          data: { preferences: JSON.stringify(preferences) },
        });

        if (config.enableAuditLogging) {
          await logAuditEvent({
            userId: req.user.id,
            action: "preferences_updated",
            ipAddress: req.ip || req.connection.remoteAddress || undefined,
            userAgent: req.headers["user-agent"] || undefined,
            details: { fields: Object.keys(parsed.data) },
          });
        }

        return res.json({ preferences });
      } catch (error) {
        console.error("Update preferences error:", error);
        return res.status(500).json({
          error: "Internal server error",
          message: "Failed to save preferences",
        });
      }
    },
  );
};
