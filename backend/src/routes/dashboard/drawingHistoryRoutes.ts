import express from "express";
import {
  canEditDrawing,
  canViewDrawing,
  getDrawingAccess,
} from "../../authz/sharing";
import { config } from "../../config";
import { decodeSnapshotField } from "../../snapshots/snapshotCodec";
import { broadcastCommittedScene } from "./sceneBroadcast";
import {
  applySceneUpdateTx,
  buildRestoredElements,
  carryBoardDefaultElementStyle,
  isVersionConflict,
} from "./sceneUpdate";
import type { DrawingRouteContext } from "./drawingRouteContext";

export const registerDrawingHistoryRoutes = (
  app: express.Express,
  context: DrawingRouteContext,
) => {
  const {
    prisma,
    optionalAuth,
    asyncHandler,
    parseJsonField,
    getRequestPrincipal,
    respondWithAuthErrorIfPresent,
  } = context;
  const parseStoredElements = (raw: string) => {
    const elements: unknown = parseJsonField<unknown>(raw, []);
    return Array.isArray(elements) ? elements : [];
  };
  // ============================================================
  // Drawing Version History
  // ============================================================

  // List snapshots (metadata only)
  app.get(
    "/drawings/:id/history",
    optionalAuth,
    asyncHandler(async (req, res) => {
      const principal = await getRequestPrincipal(req);
      const { id } = req.params;
      const access = await getDrawingAccess({
        prisma,
        principal,
        drawingId: id,
      });
      if (!canViewDrawing(access)) {
        if (respondWithAuthErrorIfPresent(req, res)) return;
        return res.status(404).json({ error: "Drawing not found" });
      }

      const requestedLimit = Number(req.query.limit ?? 50);
      const offset = Number(req.query.offset ?? 0);
      if (
        !Number.isSafeInteger(requestedLimit) ||
        requestedLimit < 1 ||
        !Number.isSafeInteger(offset) ||
        offset < 0 ||
        (req.query.limit !== undefined &&
          typeof req.query.limit !== "string") ||
        (req.query.offset !== undefined && typeof req.query.offset !== "string")
      ) {
        return res.status(400).json({ error: "Invalid history pagination" });
      }
      const limit = Math.min(requestedLimit, 200);

      const [snapshots, totalCount] = await Promise.all([
        prisma.drawingSnapshot.findMany({
          where: { drawingId: id },
          select: { id: true, version: true, createdAt: true },
          orderBy: { createdAt: "desc" },
          take: limit,
          skip: offset,
        }),
        prisma.drawingSnapshot.count({ where: { drawingId: id } }),
      ]);

      return res.json({
        snapshots,
        totalCount,
        retentionDays: config.snapshotRetentionDays,
      });
    }),
  );

  // Get full snapshot for preview
  app.get(
    "/drawings/:id/history/:snapshotId",
    optionalAuth,
    asyncHandler(async (req, res) => {
      const principal = await getRequestPrincipal(req);
      const { id, snapshotId } = req.params;
      const access = await getDrawingAccess({
        prisma,
        principal,
        drawingId: id,
      });
      if (!canViewDrawing(access)) {
        if (respondWithAuthErrorIfPresent(req, res)) return;
        return res.status(404).json({ error: "Drawing not found" });
      }

      const snapshot = await prisma.drawingSnapshot.findFirst({
        where: { id: snapshotId, drawingId: id },
      });
      if (!snapshot)
        return res.status(404).json({ error: "Snapshot not found" });

      return res.json({
        ...snapshot,
        elements: parseJsonField(decodeSnapshotField(snapshot.elements), []),
        appState: parseJsonField(decodeSnapshotField(snapshot.appState), {}),
        files: parseJsonField(decodeSnapshotField(snapshot.files), {}),
      });
    }),
  );

  // Restore a snapshot (snapshots current state first, then applies old state)
  app.post(
    "/drawings/:id/history/:snapshotId/restore",
    optionalAuth,
    asyncHandler(async (req, res) => {
      const principal = await getRequestPrincipal(req);
      const { id, snapshotId } = req.params;
      const access = await getDrawingAccess({
        prisma,
        principal,
        drawingId: id,
      });
      if (!canEditDrawing(access)) {
        if (respondWithAuthErrorIfPresent(req, res)) return;
        return res.status(404).json({ error: "Drawing not found" });
      }

      const [drawing, snapshot] = await Promise.all([
        prisma.drawing.findUnique({ where: { id }, select: { version: true } }),
        prisma.drawingSnapshot.findFirst({
          where: { id: snapshotId, drawingId: id },
        }),
      ]);
      if (!drawing) return res.status(404).json({ error: "Drawing not found" });
      if (!snapshot)
        return res.status(404).json({ error: "Snapshot not found" });

      // Decode before creating the reversible backup. A corrupt compressed
      // snapshot must not mutate history and then fail during the restore.
      const snapshotElements = decodeSnapshotField(snapshot.elements);
      const restoredAppState = decodeSnapshotField(snapshot.appState);
      const snapshotFiles = decodeSnapshotField(snapshot.files);

      // Plain snapshots can also be corrupt. The read path's JSON fallback
      // must never turn invalid history into a successful empty-scene restore.
      let restoredElements: Parameters<typeof buildRestoredElements>[0];
      let restoredFiles: Record<string, unknown>;
      try {
        const elements: unknown = JSON.parse(snapshotElements);
        const appState: unknown = JSON.parse(restoredAppState);
        const files: unknown = JSON.parse(snapshotFiles);
        const isRecord = (value: unknown): value is Record<string, unknown> =>
          value !== null && typeof value === "object" && !Array.isArray(value);
        if (
          !Array.isArray(elements) ||
          !isRecord(appState) ||
          !isRecord(files)
        ) {
          throw new Error("Invalid snapshot structure");
        }
        restoredElements = elements;
        restoredFiles = files;
      } catch {
        return res.status(400).json({
          error: "Invalid drawing history snapshot",
          message:
            "The snapshot cannot be restored without losing drawing data.",
        });
      }

      // Share the save path's transaction and version guard: the backup and
      // restore must succeed together, without overwriting a concurrent save.
      let result;
      try {
        result = await applySceneUpdateTx({
          prisma,
          drawingId: id,
          parseJsonField,
          versionGuard: drawing.version,
          mutate: (current) => ({
            data: {
              elements: JSON.stringify(
                buildRestoredElements(
                  restoredElements,
                  parseStoredElements(current.elements),
                ),
              ),
              appState: carryBoardDefaultElementStyle(
                current.appState,
                restoredAppState,
                { keepCurrent: true },
              ),
              preview: null,
            },
            incomingFiles: restoredFiles,
          }),
        });
      } catch (error) {
        if (isVersionConflict(error)) {
          return res.status(409).json({
            error: "Drawing changed during restore; please try again",
            code: "VERSION_CONFLICT",
          });
        }
        throw error;
      }

      await broadcastCommittedScene(context, req, principal, result);
      const updated = result.drawing;

      return res.json({
        ...updated,
        elements: parseJsonField(updated.elements, []),
        appState: parseJsonField(updated.appState, {}),
        files: parseJsonField(updated.files, {}),
        accessLevel: access,
      });
    }),
  );
};
