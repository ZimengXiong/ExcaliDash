import express from "express";
import { v4 as uuidv4 } from "uuid";
import { Prisma } from "../../generated/client";
import {
  canEditDrawing,
  getDrawingAccess,
  isOwnerAccess,
} from "../../authz/sharing";
import { rewritePreviewForInternedFiles } from "../../fileProcessing";
import {
  getUserTrashCollectionId,
  isTrashCollectionId,
  toInternalTrashCollectionId,
  toPublicTrashCollectionId,
} from "./trash";
import type { DrawingRouteContext } from "./drawingRouteContext";
import {
  applySceneUpdateTx,
  countLiveElements,
  isVersionConflict,
} from "./sceneUpdate";
import {
  applySceneChanges,
  diffElements,
  diffFiles,
  matchesSceneCheck,
  type SceneChanges,
  type SceneCheck,
} from "./sceneDelta";
import {
  broadcastSavedScene,
  type SavedSceneDelta,
} from "./savedSceneBroadcast";
import { collectRetainedDrawingFileIds } from "../storage/retainedFiles";
import {
  prefersMinimalReturn,
  rawJsonArray,
  rawJsonObject,
  sendJsonWithRawFields,
} from "../../utils/rawJson";

// Columns returned to clients that send `Prefer: return=minimal`.
const MINIMAL_RESULT_SELECT = {
  id: true,
  name: true,
  version: true,
  userId: true,
  collectionId: true,
  createdAt: true,
  updatedAt: true,
} as const;

type SceneUpdate = Awaited<ReturnType<typeof applySceneUpdateTx>>;

const sceneDeltaMismatch = new Error("DELTA_MISMATCH");

export const registerDrawingCreateUpdateRoutes = (
  app: express.Express,
  context: DrawingRouteContext,
) => {
  const {
    prisma,
    requireAuth,
    optionalAuth,
    asyncHandler,
    validateImportedDrawing,
    drawingCreateSchema,
    drawingUpdateSchema,
    drawingSceneDeltaSchema,
    respondWithValidationErrors,
    ensureTrashCollection,
    invalidateDrawingsCache,
    config,
    internDrawingFiles,
    parseJsonField,
    getRequestPrincipal,
    respondWithAuthErrorIfPresent,
    revalidateDrawingAccess,
    io,
  } = context;

  // Compensate only failed creation under this request's unpublished UUID.
  // Failed updates keep their tracked rows for version-guarded trim: another
  // editor may be committing references to those bytes at the same time.
  const cleanupUnreferencedInternedFiles = async (
    drawingId: string,
    knownBefore: Set<string>,
    processedFiles: Record<string, unknown> | undefined,
  ): Promise<void> => {
    const candidates = Object.keys(processedFiles ?? {}).filter(
      (fileId) => !knownBefore.has(fileId),
    );
    if (candidates.length === 0) return;
    try {
      await prisma.$transaction(async (tx) => {
        const referenced = await collectRetainedDrawingFileIds(tx, drawingId);
        if (!referenced) return;
        const deletable = candidates.filter(
          (fileId) => !referenced.has(fileId),
        );
        if (deletable.length === 0) return;
        await tx.drawingFile.deleteMany({
          where: { drawingId, fileId: { in: deletable } },
        });
      });
    } catch (cleanupError) {
      // Best-effort: a failed sweep only leaves rows for a later trim pass.
      console.warn("[files] interned-file cleanup failed:", cleanupError);
    }
  };

  const listDrawingFileIds = async (
    drawingId: string,
  ): Promise<Set<string>> => {
    const rows = await prisma.drawingFile.findMany({
      where: { drawingId },
      select: { fileId: true },
    });
    return new Set(rows.map((row) => row.fileId));
  };

  const internIncomingFiles = async (
    files: Record<string, unknown>,
    ownerUserId: string,
    drawingId: string,
  ): Promise<{ files: Record<string, unknown>; requiredFileIds: string[] }> => {
    const knownFileIds = await listDrawingFileIds(drawingId);
    const processed = await internDrawingFiles(files, ownerUserId, drawingId);
    const dataUrlOf = (file: unknown) =>
      (file as { dataURL?: unknown } | null | undefined)?.dataURL;
    const requiredFileIds = Object.keys(processed).filter((fileId) => {
      const processedUrl = dataUrlOf(processed[fileId]);
      const originalUrl = dataUrlOf(files[fileId]);
      return (
        knownFileIds.has(fileId) ||
        processedUrl === `/api/files/${drawingId}/${fileId}` ||
        (typeof originalUrl === "string" &&
          originalUrl.startsWith("data:") &&
          typeof processedUrl === "string" &&
          processedUrl !== originalUrl)
      );
    });
    return { files: processed, requiredFileIds };
  };

  const respondWithVersionConflict = (
    res: express.Response,
    currentVersion: number | null,
    code = "VERSION_CONFLICT",
  ) =>
    res.status(409).json({
      error: "Conflict",
      code,
      message: "Drawing has changed since this editor state was loaded.",
      currentVersion,
    });

  const readCurrentVersion = async (id: string): Promise<number | null> =>
    (
      await prisma.drawing.findFirst({
        where: { id },
        select: { version: true },
      })
    )?.version ?? null;

  const publishSavedScene = async (
    req: express.Request,
    drawingId: string,
    update: SceneUpdate,
    readChanges: (previousElements: unknown[]) => SceneChanges | null,
  ): Promise<void> => {
    const principal = await getRequestPrincipal(req);
    if (revalidateDrawingAccess) {
      try {
        await revalidateDrawingAccess(drawingId);
      } catch (err) {
        console.error("Failed to revalidate live drawing access:", err);
        return;
      }
    }
    if (!io) return;
    const { scene, previous, drawing } = update;
    const parseList = (raw: string) => {
      const value = parseJsonField<unknown>(raw, []);
      return Array.isArray(value) ? value : [];
    };
    const parseRecord = (raw: string) =>
      parseJsonField<Record<string, unknown>>(raw, {});
    broadcastSavedScene({
      io,
      req,
      principal,
      drawingId,
      version: drawing.version,
      readScene: () => ({
        elements: parseList(scene.elements),
        appState: parseRecord(scene.appState),
        files: parseRecord(scene.files),
      }),
      readDelta: () => {
        const changes: SceneChanges | null =
          scene.elements === previous.elements
            ? { upserts: [], removedIds: [] }
            : readChanges(parseList(previous.elements));
        if (!changes) return null;
        const delta: SavedSceneDelta = {
          baseVersion: previous.version,
          ...changes,
        };
        if (scene.appState !== previous.appState) {
          delta.appState = parseRecord(scene.appState);
        }
        if (scene.files !== previous.files) {
          delta.files = diffFiles(
            parseRecord(previous.files),
            parseRecord(scene.files),
          );
        }
        return delta;
      },
    });
  };

  const setSceneEtag = (
    res: express.Response,
    { id, version, updatedAt }: SceneUpdate["drawing"],
  ) => {
    res.setHeader(
      "ETag",
      `W/"drawing-${id}-${version}-${updatedAt.getTime()}"`,
    );
  };

  app.post(
    "/drawings",
    requireAuth,
    asyncHandler(async (req, res) => {
      if (!req.user) return res.status(401).json({ error: "Unauthorized" });

      const isImportedDrawing = req.headers["x-imported-file"] === "true";
      if (isImportedDrawing && !validateImportedDrawing(req.body)) {
        return res.status(400).json({
          error: "Invalid imported drawing file",
          message:
            "The imported file contains potentially malicious content or invalid structure",
        });
      }

      const parsed = drawingCreateSchema.safeParse(req.body);
      if (!parsed.success) {
        return respondWithValidationErrors(res, parsed.error.issues);
      }

      const payload = parsed.data as {
        name?: string;
        collectionId?: string | null;
        elements: unknown;
        appState: Record<string, unknown>;
        preview?: string | null;
        files?: Record<string, unknown>;
      };

      const drawingName = payload.name ?? "Untitled Drawing";
      const targetCollectionIdRaw =
        payload.collectionId === undefined ? null : payload.collectionId;
      const targetCollectionId =
        toInternalTrashCollectionId(targetCollectionIdRaw, req.user.id) ?? null;

      if (
        targetCollectionId &&
        !isTrashCollectionId(targetCollectionId, req.user.id)
      ) {
        const collection = await prisma.collection.findFirst({
          where: { id: targetCollectionId },
        });
        if (!collection)
          return res.status(404).json({ error: "Collection not found" });

        if (collection.userId !== req.user.id) {
          if (isTrashCollectionId(collection.id, collection.userId)) {
            return res.status(404).json({ error: "Collection not found" });
          }
          const share = await prisma.collectionShare.findFirst({
            where: {
              collectionId: targetCollectionId,
              granteeUserId: req.user.id,
              role: "edit",
            },
          });
          if (!share)
            return res
              .status(403)
              .json({ error: "No edit access to this collection" });
        }
      } else if (targetCollectionIdRaw === "trash") {
        await ensureTrashCollection(prisma, req.user.id);
      }

      const newDrawingId = uuidv4();
      const originalFiles = payload.files ?? {};
      const knownFileIdsBefore = await listDrawingFileIds(newDrawingId);
      const processedFiles = await internDrawingFiles(
        originalFiles,
        req.user.id,
        newDrawingId,
      );
      const rewritten = rewritePreviewForInternedFiles(
        payload.preview ?? null,
        originalFiles,
        processedFiles,
      );
      const processedPreview: string | null =
        typeof rewritten === "string" ? rewritten : null;

      let newDrawing;
      try {
        newDrawing = await prisma.drawing.create({
          data: {
            id: newDrawingId,
            name: drawingName,
            elements: JSON.stringify(payload.elements),
            appState: JSON.stringify(payload.appState),
            userId: req.user.id,
            collectionId: targetCollectionId,
            preview: processedPreview,
            files: JSON.stringify(processedFiles),
          },
        });
      } catch (error) {
        await cleanupUnreferencedInternedFiles(
          newDrawingId,
          knownFileIdsBefore,
          processedFiles,
        );
        throw error;
      }
      invalidateDrawingsCache();

      const { elements, appState, files, ...meta } = newDrawing;
      return sendJsonWithRawFields(
        res,
        {
          ...meta,
          collectionId: toPublicTrashCollectionId(
            newDrawing.collectionId,
            req.user.id,
          ),
        },
        {
          elements: rawJsonArray(elements),
          appState: rawJsonObject(appState),
          files: rawJsonObject(files),
        },
      );
    }),
  );

  app.put(
    "/drawings/:id",
    optionalAuth,
    asyncHandler(async (req, res) => {
      const principal = await getRequestPrincipal(req);

      const { id } = req.params;
      const access = await getDrawingAccess({
        prisma,
        principal,
        drawingId: id,
      });
      if (!canEditDrawing(access)) {
        if (respondWithAuthErrorIfPresent(req, res)) return;
        return res.status(404).json({
          error: "Drawing not found",
          message: "Drawing does not exist",
        });
      }

      const existingDrawing = await prisma.drawing.findUnique({
        where: { id },
        select: { userId: true, version: true },
      });
      if (!existingDrawing)
        return res.status(404).json({ error: "Drawing not found" });

      const parsed = drawingUpdateSchema.safeParse(req.body);
      if (!parsed.success) {
        if (config.nodeEnv === "development") {
          console.error("[API] Validation failed", {
            id,
            errors: parsed.error.issues,
          });
        }
        return respondWithValidationErrors(res, parsed.error.issues);
      }

      const payload = parsed.data as {
        name?: string;
        collectionId?: string | null;
        elements?: unknown;
        appState?: Record<string, unknown>;
        preview?: string | null;
        files?: Record<string, unknown>;
        version?: number;
        expectedVersion?: number;
      };

      const ownerUserId = existingDrawing.userId;
      const actingUserId =
        principal?.kind === "user" ? principal.userId : ownerUserId;
      const trashCollectionId = getUserTrashCollectionId(ownerUserId);
      const isSceneUpdate =
        payload.elements !== undefined ||
        payload.appState !== undefined ||
        payload.files !== undefined;

      if (
        isSceneUpdate &&
        payload.version !== undefined &&
        payload.version !== existingDrawing.version
      ) {
        return respondWithVersionConflict(res, existingDrawing.version);
      }
      // `version` is owned by applySceneUpdateTx for scene updates; do not set
      // it here.
      const data: Prisma.DrawingUpdateInput = {};

      if (payload.name !== undefined) data.name = payload.name;
      if (payload.elements !== undefined)
        data.elements = JSON.stringify(payload.elements);
      if (payload.appState !== undefined)
        data.appState = JSON.stringify(payload.appState);
      let processedFilesForUpdate: Record<string, unknown> | undefined;
      let requiredFileIdsForUpdate: string[] | undefined;
      if (payload.files !== undefined) {
        const interned = await internIncomingFiles(
          payload.files,
          ownerUserId,
          id,
        );
        processedFilesForUpdate = interned.files;
        requiredFileIdsForUpdate = interned.requiredFileIds;
        // Note: data.files is not assigned here. The union merge with the
        // authoritative current state happens inside the transaction so a
        // concurrent client's files are never whole-replaced away.
      }
      if (payload.preview !== undefined) {
        const processedPreview: unknown = processedFilesForUpdate
          ? rewritePreviewForInternedFiles(
              payload.preview,
              payload.files ?? {},
              processedFilesForUpdate,
            )
          : payload.preview;
        data.preview =
          typeof processedPreview === "string" ? processedPreview : null;
      }

      if (payload.collectionId !== undefined) {
        if (!isOwnerAccess(access)) {
          return res.status(403).json({
            error: "Forbidden",
            message: "Only the owner can move drawings between collections",
          });
        }
        if (payload.collectionId === "trash") {
          await ensureTrashCollection(prisma, ownerUserId);
          (data as Prisma.DrawingUncheckedUpdateInput).collectionId =
            trashCollectionId;
        } else if (payload.collectionId) {
          const ownedCollection = await prisma.collection.findFirst({
            where: { id: payload.collectionId, userId: actingUserId },
          });
          if (!ownedCollection) {
            const editableShare = await prisma.collectionShare.findFirst({
              where: {
                collectionId: payload.collectionId,
                granteeUserId: actingUserId,
                role: "edit",
              },
              select: {
                id: true,
                collection: { select: { id: true, userId: true } },
              },
            });
            if (
              !editableShare ||
              isTrashCollectionId(
                editableShare.collection.id,
                editableShare.collection.userId,
              )
            ) {
              return res.status(404).json({ error: "Collection not found" });
            }
          }
          (data as Prisma.DrawingUncheckedUpdateInput).collectionId =
            payload.collectionId;
        } else {
          (data as Prisma.DrawingUncheckedUpdateInput).collectionId = null;
        }
      }

      const minimal = prefersMinimalReturn(req);
      const snapshotMinIntervalMs = config.snapshotMinIntervalMs ?? 0;
      let updatedDrawing: SceneUpdate["drawing"] | null = null;
      let sceneUpdate: SceneUpdate | undefined;

      try {
        if (isSceneUpdate) {
          sceneUpdate = await applySceneUpdateTx({
            prisma,
            drawingId: id,
            parseJsonField,
            versionGuard:
              payload.version !== undefined ? payload.version : "optimistic",
            maxRetries: payload.version === undefined ? 2 : 0,
            mutate: () => ({
              data,
              incomingFiles: processedFilesForUpdate,
              requiredFileIds: requiredFileIdsForUpdate,
              liveCount:
                payload.elements !== undefined
                  ? countLiveElements(payload.elements)
                  : undefined,
            }),
            resultSelect: minimal ? MINIMAL_RESULT_SELECT : undefined,
            snapshotCoalescing:
              snapshotMinIntervalMs > 0
                ? { minIntervalMs: snapshotMinIntervalMs }
                : undefined,
          });
          updatedDrawing = sceneUpdate.drawing;
        } else {
          const expectedVersion =
            payload.preview === undefined ? undefined : payload.expectedVersion;
          const updateResult = await prisma.drawing.updateMany({
            where: { id, version: expectedVersion },
            data,
          });
          if (updateResult.count === 0) {
            if (expectedVersion !== undefined) {
              const current = await prisma.drawing.findUnique({
                where: { id },
                select: { id: true, version: true, updatedAt: true },
              });
              if (current) return res.json({ ...current, skipped: true });
            }
            return res.status(404).json({ error: "Drawing not found" });
          }
          if (payload.collectionId !== undefined) {
            try {
              await revalidateDrawingAccess?.(id);
            } catch (err) {
              console.error("Failed to revalidate live drawing access:", err);
            }
          }
          updatedDrawing = await prisma.drawing.findFirst({
            where: { id },
            ...(minimal ? { select: MINIMAL_RESULT_SELECT } : {}),
          });
        }
      } catch (error) {
        // Do not reclaim interned rows here. Under PostgreSQL READ COMMITTED,
        // a concurrent valid save may have checked these rows without having
        // committed its scene yet. Guarded trim reclaims unused rows and their
        // exact S3 generations after owning the drawing's version update.
        if (isSceneUpdate && isVersionConflict(error)) {
          return respondWithVersionConflict(res, await readCurrentVersion(id));
        }
        throw error;
      }
      if (!updatedDrawing) {
        return res.status(404).json({ error: "Drawing not found" });
      }
      invalidateDrawingsCache();

      // Revalidate after access-changing moves and before each saved-scene
      // broadcast so a passive listener cannot keep access after revocation.
      if (sceneUpdate) {
        await publishSavedScene(req, id, sceneUpdate, (previousElements) =>
          Array.isArray(payload.elements)
            ? diffElements(previousElements, payload.elements)
            : null,
        );
      }

      // Cheap validator so Express does not hash a multi-MB body.
      setSceneEtag(res, updatedDrawing);
      const collectionId = toPublicTrashCollectionId(
        updatedDrawing.collectionId ?? null,
        ownerUserId,
      );
      if (minimal) {
        return res.json({
          ...updatedDrawing,
          collectionId,
          accessLevel: access,
        });
      }
      const { elements, appState, files, ...meta } = updatedDrawing;
      return sendJsonWithRawFields(
        res,
        { ...meta, collectionId, accessLevel: access },
        {
          elements: rawJsonArray(elements),
          appState: rawJsonObject(appState),
          files: rawJsonObject(files),
        },
      );
    }),
  );

  app.patch(
    "/drawings/:id/scene",
    optionalAuth,
    asyncHandler(async (req, res) => {
      const principal = await getRequestPrincipal(req);
      const { id } = req.params;
      const access = await getDrawingAccess({
        prisma,
        principal,
        drawingId: id,
      });
      if (!canEditDrawing(access)) {
        if (respondWithAuthErrorIfPresent(req, res)) return;
        return res.status(404).json({
          error: "Drawing not found",
          message: "Drawing does not exist",
        });
      }

      const parsed = drawingSceneDeltaSchema.safeParse(req.body);
      if (!parsed.success) {
        return respondWithValidationErrors(res, parsed.error.issues);
      }
      const payload = parsed.data as SceneChanges & {
        baseVersion: number;
        appState?: Record<string, unknown>;
        files?: Record<string, unknown>;
        check?: SceneCheck;
      };

      const existing = await prisma.drawing.findUnique({
        where: { id },
        select: { userId: true, version: true },
      });
      if (!existing) {
        return res.status(404).json({ error: "Drawing not found" });
      }
      if (existing.version !== payload.baseVersion) {
        return respondWithVersionConflict(res, existing.version);
      }

      const interned = payload.files
        ? await internIncomingFiles(payload.files, existing.userId, id)
        : undefined;
      const changesElements =
        payload.upserts.length > 0 ||
        payload.removedIds.length > 0 ||
        Boolean(payload.moves?.length);
      const snapshotMinIntervalMs = config.snapshotMinIntervalMs ?? 0;

      let sceneUpdate: SceneUpdate;
      try {
        sceneUpdate = await applySceneUpdateTx({
          prisma,
          drawingId: id,
          parseJsonField,
          versionGuard: payload.baseVersion,
          mutate: (current) => {
            const data: Prisma.DrawingUpdateInput = {};
            if (payload.appState !== undefined) {
              data.appState = JSON.stringify(payload.appState);
            }
            const mutation = {
              data,
              incomingFiles: interned?.files,
              requiredFileIds: interned?.requiredFileIds,
            };
            if (!changesElements) return mutation;
            const base = parseJsonField<unknown>(current.elements, null);
            const elements = Array.isArray(base)
              ? applySceneChanges(base, payload)
              : null;
            if (!elements || !matchesSceneCheck(elements, payload.check)) {
              throw sceneDeltaMismatch;
            }
            data.elements = JSON.stringify(elements);
            return {
              ...mutation,
              liveCount: countLiveElements(elements),
              previousLiveCount: countLiveElements(base),
            };
          },
          resultSelect: MINIMAL_RESULT_SELECT,
          snapshotCoalescing:
            snapshotMinIntervalMs > 0
              ? { minIntervalMs: snapshotMinIntervalMs }
              : undefined,
        });
      } catch (error) {
        if (error === sceneDeltaMismatch) {
          return respondWithVersionConflict(
            res,
            await readCurrentVersion(id),
            "DELTA_MISMATCH",
          );
        }
        if (isVersionConflict(error)) {
          return respondWithVersionConflict(res, await readCurrentVersion(id));
        }
        throw error;
      }
      invalidateDrawingsCache();
      await publishSavedScene(req, id, sceneUpdate, () => ({
        upserts: payload.upserts,
        removedIds: payload.removedIds,
        ...(payload.moves?.length ? { moves: payload.moves } : {}),
      }));

      setSceneEtag(res, sceneUpdate.drawing);
      return res.json({
        ...sceneUpdate.drawing,
        collectionId: toPublicTrashCollectionId(
          sceneUpdate.drawing.collectionId ?? null,
          existing.userId,
        ),
        accessLevel: access,
      });
    }),
  );
};
