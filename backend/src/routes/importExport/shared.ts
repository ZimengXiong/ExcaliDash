import express from "express";
import path from "path";
import { promises as fsPromises } from "fs";
import JSZip from "jszip";
import { z } from "zod";
import { Prisma, PrismaClient } from "../../generated/client";
import { sanitizeDrawingData } from "../../security";
import { encodeSnapshotField } from "../../snapshots/snapshotCodec";

export class ImportValidationError extends Error {
  status: number;

  constructor(message: string, status = 400) {
    super(message);
    this.name = "ImportValidationError";
    this.status = status;
  }
}

export const excalidashManifestSchemaV1 = z.object({
  format: z.literal("excalidash"),
  formatVersion: z.literal(1),
  exportedAt: z.string().min(1),
  excalidashBackendVersion: z.string().optional(),
  userId: z.string().optional(),
  unorganizedFolder: z.string().min(1),
  // Optional recovery metadata: missing bytes are never represented as bundled.
  missingImages: z
    .array(
      z.object({
        drawingId: z.string().min(1),
        fileId: z.string().regex(/^[\w-]{1,200}$/),
      }),
    )
    .optional(),
  collections: z.array(
    z.object({
      id: z.string().min(1),
      name: z.string(),
      folder: z.string().min(1),
      createdAt: z.string().optional(),
      updatedAt: z.string().optional(),
    }),
  ),
  drawings: z.array(
    z.object({
      id: z.string().min(1),
      name: z.string(),
      filePath: z.string().min(1),
      collectionId: z.string().nullable(),
      version: z.number().int().optional(),
      createdAt: z.string().optional(),
      updatedAt: z.string().optional(),
    }),
  ),
});

export const backupHistorySchema = z
  .array(
    z.object({
      id: z.string().min(1),
      version: z.number().int().nonnegative(),
      createdAt: z.string().datetime(),
      elements: z.array(z.unknown()),
      appState: z.record(z.string(), z.unknown()),
      files: z.record(z.string(), z.unknown()),
      sharedFileIds: z.array(z.string().regex(/^[\w-]{1,200}$/)).optional(),
    }),
  )
  .max(10000);

/**
 * Prisma rolls an interactive transaction back after 5 seconds by default. An
 * import writes every drawing and history snapshot in one transaction, so it
 * gets as long as proxy_read_timeout in frontend/nginx.conf.template.
 */
export const IMPORT_TRANSACTION_OPTIONS = { timeout: 5 * 60 * 1000 };

export type RegisterImportExportDeps = {
  app: express.Express;
  prisma: PrismaClient;
  requireAuth: express.RequestHandler;
  asyncHandler: <T = void>(
    fn: (
      req: express.Request,
      res: express.Response,
      next: express.NextFunction,
    ) => Promise<T>,
  ) => express.RequestHandler;
  upload: any;
  uploadDir: string;
  backendRoot: string;
  getBackendVersion: () => string;
  parseJsonField: <T>(rawValue: string | null | undefined, fallback: T) => T;
  sanitizeText: (input: unknown, maxLength?: number) => string;
  validateImportedDrawing: (data: unknown) => boolean;
  ensureTrashCollection: (
    db: Prisma.TransactionClient | PrismaClient,
    userId: string,
  ) => Promise<void>;
  removeFileIfExists: (filePath?: string) => Promise<void>;
  verifyDatabaseIntegrityAsync: (filePath: string) => Promise<boolean>;
  MAX_IMPORT_ARCHIVE_ENTRIES: number;
  MAX_IMPORT_COLLECTIONS: number;
  MAX_IMPORT_DRAWINGS: number;
  MAX_IMPORT_MANIFEST_BYTES: number;
  MAX_IMPORT_DRAWING_BYTES: number;
  MAX_IMPORT_TOTAL_EXTRACTED_BYTES: number;
  MAX_UPLOAD_SIZE_BYTES: number;
};

const getZipEntries = (zip: JSZip) =>
  Object.values(zip.files).filter((entry) => !entry.dir);

const normalizeArchivePath = (filePath: string): string =>
  path.posix.normalize(filePath.replace(/\\/g, "/"));

export const assertSafeArchivePath = (filePath: string) => {
  const normalized = normalizeArchivePath(filePath);
  if (
    normalized.length === 0 ||
    path.posix.isAbsolute(normalized) ||
    normalized === ".." ||
    normalized.startsWith("../") ||
    normalized.includes("\0")
  ) {
    throw new ImportValidationError(`Unsafe archive path: ${filePath}`);
  }
};

export const assertSafeZipArchive = (zip: JSZip, maxEntries: number) => {
  const entries = getZipEntries(zip);
  if (entries.length > maxEntries) {
    throw new ImportValidationError("Archive contains too many files");
  }
  for (const entry of entries) {
    assertSafeArchivePath(entry.name);
  }
};

export const getSafeZipEntry = (zip: JSZip, filePath: string) => {
  const normalizedPath = normalizeArchivePath(filePath);
  assertSafeArchivePath(normalizedPath);
  return zip.file(normalizedPath);
};

export const sanitizePathSegment = (
  input: string,
  fallback: string,
): string => {
  const value = typeof input === "string" ? input.trim() : "";
  const cleaned = value
    .replace(/[<>:"/\\|?*\x00-\x1F]/g, "_")
    .replace(/\s+/g, " ")
    .slice(0, 120)
    .trim();
  const withoutLeadingDots = cleaned.replace(/^\.+/, "").trim();
  if (withoutLeadingDots.length === 0) return fallback;
  if (withoutLeadingDots === "." || withoutLeadingDots === "..")
    return fallback;
  return withoutLeadingDots;
};

export const makeUniqueName = (base: string, used: Set<string>): string => {
  let candidate = base;
  let n = 2;
  while (used.has(candidate)) {
    candidate = `${base}__${n}`;
    n += 1;
  }
  used.add(candidate);
  return candidate;
};

export const findFirstDuplicate = (values: string[]): string | null => {
  const seen = new Set<string>();
  for (const value of values) {
    if (seen.has(value)) return value;
    seen.add(value);
  }
  return null;
};

export const normalizeNonEmptyId = (value: unknown): string | null => {
  if (typeof value !== "string") return null;
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : null;
};

export const getUserTrashCollectionId = (userId: string): string =>
  `trash:${userId}`;

export const isTrashCollectionId = (
  collectionId: string | null | undefined,
  userId: string,
): boolean =>
  Boolean(collectionId) &&
  (collectionId === "trash" ||
    collectionId === getUserTrashCollectionId(userId));

export const toPublicTrashCollectionId = (
  collectionId: string | null | undefined,
  userId: string,
): string | null =>
  isTrashCollectionId(collectionId, userId) ? "trash" : (collectionId ?? null);

export const findSqliteTable = (
  tables: string[],
  candidates: string[],
): string | null => {
  const byLower = new Map(tables.map((t) => [t.toLowerCase(), t]));
  for (const candidate of candidates) {
    const found = byLower.get(candidate.toLowerCase());
    if (found) return found;
  }
  return null;
};

export const parseOptionalJson = <T>(raw: unknown, fallback: T): T => {
  if (typeof raw === "string") {
    try {
      return JSON.parse(raw) as T;
    } catch {
      throw new ImportValidationError("Legacy drawing contains invalid JSON");
    }
  }
  if (typeof raw === "object" && raw !== null) {
    return raw as T;
  }
  return fallback;
};

// Validate source fields before defaults or sanitization can disguise a
// corrupt drawing as an empty scene and overwrite a same-ID live drawing.
export const assertImportedScene = (scene: {
  elements: unknown;
  appState: unknown;
  files: unknown;
}) => {
  const isRecord = (value: unknown) =>
    typeof value === "object" && value !== null && !Array.isArray(value);
  if (
    !Array.isArray(scene.elements) ||
    !isRecord(scene.appState) ||
    !isRecord(scene.files)
  ) {
    throw new ImportValidationError("Drawing contains invalid scene fields");
  }
};

const managedReferencePath = (value: unknown): string | null => {
  if (typeof value !== "string") return null;
  let pathname = value;
  if (/^https?:\/\//i.test(value)) {
    try {
      pathname = new URL(value).pathname;
    } catch {
      return null;
    }
  }
  return /^\/api\/files(?:\/|$)/i.test(pathname) ? pathname : null;
};

export const getRequiredImportedFileIds = (
  sourceFiles: Record<string, unknown>,
  processedFiles: Record<string, unknown>,
  drawingId: string,
  knownBefore: Set<string>,
  declaredMissing = new Set<string>(),
): string[] =>
  Object.entries(processedFiles)
    .filter(([fileId, file]) => {
      const processedUrl = (file as { dataURL?: unknown } | null)?.dataURL;
      const sourceUrl = (sourceFiles[fileId] as { dataURL?: unknown } | null)
        ?.dataURL;
      const managedPath = managedReferencePath(processedUrl);
      if (managedPath && sourceUrl === processedUrl) {
        if (declaredMissing.has(fileId) && !knownBefore.has(fileId))
          return false;
        // An imported scene cannot borrow managed URLs from another drawing
        // or host. Only already-owned files or newly interned bytes are usable.
        if (
          managedPath !== `/api/files/${drawingId}/${fileId}` ||
          !knownBefore.has(fileId)
        ) {
          throw new ImportValidationError(
            "Backup contains unresolved drawing image references. Export from the source server with image bytes included, or use an explicitly marked recovery copy.",
          );
        }
      }
      return (
        knownBefore.has(fileId) ||
        processedUrl === `/api/files/${drawingId}/${fileId}` ||
        (typeof sourceUrl === "string" &&
          sourceUrl.startsWith("data:") &&
          typeof processedUrl === "string" &&
          processedUrl !== sourceUrl)
      );
    })
    .map(([fileId]) => fileId);

export const assertImportedFilesAvailable = async (
  tx: Prisma.TransactionClient,
  drawingId: string,
  requiredFileIds: string[],
) => {
  if (requiredFileIds.length === 0) return;
  const stored = await tx.drawingFile.count({
    where: { drawingId, fileId: { in: requiredFileIds } },
  });
  if (stored !== requiredFileIds.length) {
    throw new ImportValidationError(
      "Drawing image bytes changed during import; please try again",
      409,
    );
  }
};

export const replaceImportedDrawing = async (
  tx: Prisma.TransactionClient,
  existing: {
    id: string;
    userId: string;
    version: number;
    elements: string;
    appState: string;
    files: string;
  },
  data: Prisma.DrawingUncheckedUpdateManyInput,
) => {
  await tx.drawingSnapshot.create({
    data: {
      drawingId: existing.id,
      version: existing.version,
      elements: encodeSnapshotField(existing.elements),
      appState: encodeSnapshotField(existing.appState),
      files: encodeSnapshotField(existing.files),
    },
  });
  const updated = await tx.drawing.updateMany({
    where: {
      id: existing.id,
      userId: existing.userId,
      version: existing.version,
    },
    data: { ...data, version: { increment: 1 } },
  });
  if (updated.count !== 1) {
    throw new ImportValidationError(
      "Drawing changed during import; please try again",
      409,
    );
  }
};

const isPathInsideDirectory = (
  candidatePath: string,
  rootDir: string,
): boolean => {
  const relativePath = path.relative(rootDir, candidatePath);
  return (
    relativePath === "" ||
    (!relativePath.startsWith("..") && !path.isAbsolute(relativePath))
  );
};

const isSafeMulterTempFilename = (value: string): boolean =>
  /^[a-f0-9]{32}$/.test(value);

export const resolveSafeUploadedFilePath = async (
  fileMeta: { filename?: unknown },
  uploadRoot: string,
): Promise<string> => {
  const absoluteUploadRoot = path.resolve(uploadRoot);
  let canonicalUploadRoot = absoluteUploadRoot;

  try {
    canonicalUploadRoot = await fsPromises.realpath(absoluteUploadRoot);
  } catch {
    throw new ImportValidationError("Invalid upload path");
  }

  const filename =
    typeof fileMeta.filename === "string" ? fileMeta.filename : "";
  if (!isSafeMulterTempFilename(filename)) {
    throw new ImportValidationError("Invalid upload path");
  }

  const joinedPath = path.resolve(canonicalUploadRoot, filename);
  if (!isPathInsideDirectory(joinedPath, canonicalUploadRoot)) {
    throw new ImportValidationError("Invalid upload path");
  }

  return joinedPath;
};

export const openReadonlySqliteDb = (filePath: string): any => {
  try {
    const { DatabaseSync } = require("node:sqlite") as any;
    return new DatabaseSync(filePath, {
      readOnly: true,
      enableForeignKeyConstraints: false,
    });
  } catch {
    const Database = require("better-sqlite3") as any;
    return new Database(filePath, { readonly: true, fileMustExist: true });
  }
};

export const getCurrentLatestPrismaMigrationName = async (
  backendRoot: string,
): Promise<string | null> => {
  const readMigrationDirs = async (
    migrationsDir: string,
  ): Promise<string[]> => {
    const entries = await fsPromises.readdir(migrationsDir, {
      withFileTypes: true,
    });
    return entries
      .filter((e) => e.isDirectory())
      .map((e) => e.name)
      .filter((name) => /^\d{14}_.+/.test(name))
      .sort();
  };

  try {
    const providerMigrationsDir = path.resolve(
      backendRoot,
      "prisma/migrations/sqlite",
    );

    let dirs: string[] = [];
    try {
      dirs = await readMigrationDirs(providerMigrationsDir);
    } catch {
      dirs = [];
    }

    if (dirs.length === 0) {
      dirs = await readMigrationDirs(
        path.resolve(backendRoot, "prisma/migrations"),
      );
    }

    if (dirs.length === 0) return null;
    return dirs[dirs.length - 1] || null;
  } catch {
    return null;
  }
};

export { sanitizeDrawingData };
