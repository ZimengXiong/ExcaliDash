import { createHash } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import {
  editor,
  expect,
  expectConverged,
  liveIds,
  owner,
  test,
  type ApiClient,
  type DrawingRecord,
} from "./harness";
import { shape, type SceneElement } from "./editor";
import { createPng, expectPainted, sha256, type TestImage } from "./media";
import {
  PROVIDER,
  hashPassword,
  migrateTo,
  withDatabase,
  type Database,
} from "./stack";

type Baseline = { release: string; migration: string; storesImages: boolean };

const V0_5_1: Baseline = {
  release: "v0.5.1",
  migration: "20260415122313_add_drawing_snapshots",
  storesImages: false,
};
const V0_6_9: Baseline = {
  release: "v0.6.9",
  migration: "20260823120000_restore_ai_agent",
  storesImages: true,
};

const withSortedKeys = (_key: string, value: unknown) =>
  value && typeof value === "object" && value.constructor === Object
    ? Object.fromEntries(
        Object.entries(value).sort(([left], [right]) =>
          left < right ? -1 : 1,
        ),
      )
    : value;

const digest = (value: unknown): string =>
  createHash("sha256")
    .update(JSON.stringify(value, withSortedKeys))
    .digest("hex")
    .slice(0, 16);

type SeedScene = { elements: SceneElement[]; image?: TestImage };
type SeedDrawing = SeedScene & {
  id: string;
  name: string;
  collectionId: string | null;
  version: number;
  history: (SeedScene & { version: number })[];
};

const IMAGE_ID = "seed-image-file";
const picture = createPng("seed.png", 1600, 320);
const olderPicture = createPng("older.png", 800, 160);

const imageElement = (image: TestImage): SceneElement =>
  shape(
    "seed-image",
    { x: 100, y: 100, width: image.width / 2, height: image.height / 2 },
    {
      type: "image",
      backgroundColor: "transparent",
      fileId: image === picture ? IMAGE_ID : `${IMAGE_ID}-older`,
      status: "saved",
      scale: [1, 1],
      crop: null,
      index: "a0",
    },
  );

const grid = (count: number): SceneElement[] =>
  Array.from({ length: count }, (_, index) =>
    shape(
      `node-${String(index).padStart(3, "0")}`,
      { x: 100 + (index % 10) * 150, y: 100 + Math.floor(index / 10) * 110 },
      {
        index: `b${String(index).padStart(3, "0")}V`,
        version: 3,
        versionNonce: index + 1,
      },
    ),
  );

const PLAIN_NAME = "Drafts <draft> & a < b";
const collections = [
  { id: "seed-plans", name: "Plans" },
  { id: "seed-drafts", name: PLAIN_NAME },
];
const TRASH = `trash:${owner.id}`;

const seedDrawings: SeedDrawing[] = [
  {
    id: "seed-architecture",
    name: "Architecture",
    collectionId: "seed-plans",
    version: 7,
    elements: grid(60),
    history: [
      { version: 5, elements: grid(20) },
      { version: 6, elements: grid(40) },
    ],
  },
  {
    id: "seed-photo",
    name: "Site photo",
    collectionId: "seed-drafts",
    version: 4,
    elements: [imageElement(picture)],
    image: picture,
    history: [
      {
        version: 3,
        elements: [imageElement(olderPicture)],
        image: olderPicture,
      },
    ],
  },
  {
    id: "seed-plain",
    name: PLAIN_NAME,
    collectionId: null,
    version: 1,
    elements: grid(2),
    history: [],
  },
  {
    id: "seed-trashed",
    name: "Thrown away",
    collectionId: TRASH,
    version: 2,
    elements: grid(3),
    history: [{ version: 1, elements: [] }],
  },
];

const insert = (
  database: Database,
  table: string,
  row: Record<string, unknown>,
) => {
  const columns = Object.keys(row);
  const placeholders = columns.map((_, index) =>
    PROVIDER === "sqlite" ? "?" : `$${index + 1}`,
  );
  return database.$executeRawUnsafe(
    `INSERT INTO "${table}" (${columns.map((column) => `"${column}"`).join(", ")}) VALUES (${placeholders.join(", ")})`,
    ...Object.values(row),
  );
};

const seedOldRelease = async (databaseUrl: string, baseline: Baseline) => {
  await migrateTo(databaseUrl, baseline.migration);
  const createdAt = new Date(Date.now() - 3_600_000);
  const times = { createdAt, updatedAt: createdAt };
  const imageId = (image: TestImage) =>
    image === picture ? IMAGE_ID : `${IMAGE_ID}-older`;
  const filesJson = (drawingId: string, image?: TestImage) =>
    JSON.stringify(
      image
        ? {
            [imageId(image)]: {
              id: imageId(image),
              mimeType: image.mimeType,
              created: 1,
              dataURL: baseline.storesImages
                ? `/api/files/${drawingId}/${imageId(image)}`
                : `data:image/png;base64,${image.bytes.toString("base64")}`,
            },
          }
        : {},
    );
  const appState = JSON.stringify({
    viewBackgroundColor: "#ffffff",
    gridSize: null,
  });

  await withDatabase(databaseUrl, async (database) => {
    await database.$executeRawUnsafe(`DELETE FROM "SystemConfig"`);
    await insert(database, "SystemConfig", {
      id: "default",
      authEnabled: true,
      authOnboardingCompleted: true,
      registrationEnabled: false,
      ...times,
    });
    for (const { password, ...user } of [owner, editor]) {
      await insert(database, "User", {
        ...user,
        passwordHash: await hashPassword(password),
        ...times,
      });
    }
    for (const collection of [...collections, { id: TRASH, name: "Trash" }]) {
      await insert(database, "Collection", {
        ...collection,
        userId: owner.id,
        ...times,
      });
    }
    for (const drawing of seedDrawings) {
      await insert(database, "Drawing", {
        id: drawing.id,
        name: drawing.name,
        elements: JSON.stringify(drawing.elements),
        appState,
        files: filesJson(drawing.id, drawing.image),
        version: drawing.version,
        userId: owner.id,
        collectionId: drawing.collectionId,
        ...times,
      });
      for (const { version, elements, image } of drawing.history) {
        await insert(database, "DrawingSnapshot", {
          id: `${drawing.id}-v${version}`,
          drawingId: drawing.id,
          version,
          elements: JSON.stringify(elements),
          appState,
          files: filesJson(drawing.id, image),
          createdAt: new Date(createdAt.getTime() + version * 1000),
        });
      }
      if (!baseline.storesImages) continue;
      for (const { image } of [drawing, ...drawing.history]) {
        if (!image) continue;
        await insert(database, "DrawingFile", {
          drawingId: drawing.id,
          fileId: imageId(image),
          mimeType: image.mimeType,
          sizeBytes: image.bytes.length,
          storage: "db",
          data: image.bytes,
          createdAt,
        });
      }
    }
    await insert(database, "DrawingPermission", {
      id: "seed-permission",
      drawingId: "seed-architecture",
      granteeUserId: editor.id,
      permission: "edit",
      createdByUserId: owner.id,
      ...times,
    });
    await insert(database, "CollectionShare", {
      id: "seed-share",
      collectionId: "seed-drafts",
      granteeUserId: editor.id,
      role: "view",
      createdByUserId: owner.id,
      ...times,
    });
    await insert(database, "Library", {
      id: `user_${owner.id}`,
      items: JSON.stringify([
        { id: "seed-library", status: "unpublished", created: 1, elements: [] },
      ]),
      ...times,
    });
  });
};

const TABLES = [
  "User",
  "Collection",
  "Drawing",
  "DrawingSnapshot",
  "DrawingPermission",
  "CollectionShare",
  "Library",
];

type TableRows = Record<string, { columns: string[]; rows: string[] }>;

const readRows = (
  databaseUrl: string,
  tables: string[],
  previous?: TableRows,
): Promise<TableRows> =>
  withDatabase(databaseUrl, async (database) => {
    const result: TableRows = {};
    for (const table of tables) {
      const rows = await database.$queryRawUnsafe<Record<string, unknown>[]>(
        `SELECT * FROM "${table}"`,
      );
      const columns =
        previous?.[table].columns ?? Object.keys(rows[0] ?? {}).sort();
      result[table] = {
        columns,
        rows: rows
          .map((row) =>
            digest(
              columns.map((column) =>
                row[column] instanceof Uint8Array
                  ? sha256(Buffer.from(row[column]))
                  : row[column],
              ),
            ),
          )
          .sort(),
      };
    }
    return result;
  });

type SceneSummary = {
  version: number;
  scene: string;
  images: Record<string, string>;
};
type AccountSummary = {
  collections: string[];
  drawings: Record<
    string,
    SceneSummary & {
      name: string;
      collection: string | null;
      history: SceneSummary[];
    }
  >;
};

const seededSummary = (): AccountSummary => {
  const summarize = (scene: SeedScene & { version: number }): SceneSummary => ({
    version: scene.version,
    scene: digest(scene.elements),
    images: scene.image
      ? {
          [scene.image === picture ? IMAGE_ID : `${IMAGE_ID}-older`]: sha256(
            scene.image.bytes,
          ),
        }
      : {},
  });
  const names = new Map(collections.map(({ id, name }) => [id, name]));
  return {
    collections: collections.map(({ name }) => name).sort(),
    drawings: Object.fromEntries(
      seedDrawings.map((drawing) => [
        drawing.id,
        {
          ...summarize(drawing),
          name: drawing.name,
          collection:
            drawing.collectionId === TRASH
              ? "Trash"
              : drawing.collectionId && names.get(drawing.collectionId)!,
          history: drawing.history.map(summarize),
        },
      ]),
    ),
  };
};

const accountSummary = async (api: ApiClient): Promise<AccountSummary> => {
  const summarize = async (
    drawingId: string,
    scene: Pick<DrawingRecord, "version" | "elements" | "files">,
  ): Promise<SceneSummary> => {
    const images: Record<string, string> = {};
    for (const [fileId, file] of Object.entries(scene.files)) {
      const dataURL = file.dataURL ?? "";
      if (dataURL.startsWith("data:")) {
        images[fileId] = sha256(Buffer.from(dataURL.split(",")[1], "base64"));
        continue;
      }
      const response = await api.request.get(
        api.url(`/files/${drawingId}/${fileId}`),
      );
      images[fileId] = response.ok()
        ? sha256(await response.body())
        : `HTTP ${response.status()}`;
    }
    return { version: scene.version, scene: digest(scene.elements), images };
  };

  const owned = (
    await api.json<{ id: string; name: string; isOwner: boolean }[]>(
      "GET",
      "/collections",
    )
  ).filter(({ isOwner }) => isOwner);
  const names = new Map(owned.map(({ id, name }) => [id, name]));
  const listed = [
    ...(await api.json("GET", "/drawings?limit=200")).drawings,
    ...(await api.json("GET", "/drawings?limit=200&collectionId=trash"))
      .drawings,
  ] as { id: string }[];
  const drawings: AccountSummary["drawings"] = {};
  for (const { id } of listed) {
    const drawing = await api.getDrawing(id);
    const { snapshots } = await api.json<{
      snapshots: { id: string; version: number }[];
    }>("GET", `/drawings/${id}/history?limit=200`);
    const history: SceneSummary[] = [];
    for (const snapshot of snapshots.sort(
      (left, right) => left.version - right.version,
    )) {
      history.push(
        await summarize(
          id,
          await api.json("GET", `/drawings/${id}/history/${snapshot.id}`),
        ),
      );
    }
    drawings[id] = {
      ...(await summarize(id, drawing)),
      name: drawing.name,
      collection: drawing.collectionId
        ? (names.get(drawing.collectionId) ?? drawing.collectionId)
        : null,
      history,
    };
  }
  return {
    collections: owned
      .map(({ name }) => name)
      .filter((name) => name !== "Trash")
      .sort(),
    drawings,
  };
};

const withoutNames = (summary: AccountSummary) =>
  Object.fromEntries(
    Object.entries(summary.drawings).map(
      ([id, { name: _name, collection: _collection, ...rest }]) => [id, rest],
    ),
  );

const namesOf = (summary: AccountSummary) => ({
  collections: summary.collections,
  drawings: Object.fromEntries(
    Object.entries(summary.drawings).map(([id, { name, collection }]) => [
      id,
      { name, collection },
    ]),
  ),
});

const databaseFile = (databaseUrl: string) => databaseUrl.replace(/^file:/, "");

for (const baseline of [V0_5_1, V0_6_9]) {
  test(`a ${baseline.release} database keeps every drawing, image and version through an upgrade and a restart`, async ({
    newDatabase,
    openApi,
    openSession,
    startStack,
  }) => {
    const databaseUrl = newDatabase();
    await seedOldRelease(databaseUrl, baseline);
    const tables = baseline.storesImages ? [...TABLES, "DrawingFile"] : TABLES;
    const before = await readRows(databaseUrl, tables);
    expect(before.Drawing.rows).toHaveLength(seedDrawings.length);

    const stack = await startStack({ databaseUrl, seedUsers: false });
    expect(await readRows(databaseUrl, tables, before)).toEqual(before);
    const api = await openApi(owner, stack.baseURL);
    expect(await accountSummary(api)).toEqual(seededSummary());

    await stack.restartBackend();
    expect(await readRows(databaseUrl, tables, before)).toEqual(before);
    expect(await accountSummary(api)).toEqual(seededSummary());

    const session = await openSession(owner, { baseURL: stack.baseURL });
    const tab = await session.openTab("seed-photo");
    await tab.zoomToFit();
    await expectPainted(tab, "seed-image", "the old image is painted");
    const added = await tab.draw("rectangle", {
      x: 100,
      y: 300,
      width: 200,
      height: 100,
    });
    await expect
      .poll(async () => liveIds(await api.getDrawing("seed-photo")))
      .toContain(added);
    const final = await expectConverged(api, session, [tab]);
    expect(liveIds(final)).toEqual(["seed-image", added].sort());

    const sharedApi = await openApi(editor, stack.baseURL);
    expect((await sharedApi.getDrawing("seed-architecture")).id).toBe(
      "seed-architecture",
    );
  });
}

test("a backup exported from the app restores completely into an empty server", async ({
  newDatabase,
  openApi,
  openSession,
  startStack,
}, testInfo) => {
  const databaseUrl = newDatabase();
  await seedOldRelease(databaseUrl, V0_6_9);
  const source = await startStack({ databaseUrl, seedUsers: false });
  const sourceApi = await openApi(owner, source.baseURL);
  await sourceApi.putScene("seed-architecture", (elements) =>
    elements.slice(0, 50),
  );
  const expected = await accountSummary(sourceApi);
  expect(expected.drawings["seed-architecture"].history).toHaveLength(3);

  const sourceSession = await openSession(owner, { baseURL: source.baseURL });
  const exportPage = await sourceSession.newPage();
  await exportPage.goto("/settings");
  const download = exportPage.waitForEvent("download");
  await exportPage.getByRole("button", { name: "Export", exact: true }).click();
  const backup = testInfo.outputPath("backup.excalidash");
  await (await download).saveAs(backup);
  expect(await accountSummary(sourceApi)).toEqual(expected);

  const fresh = await startStack({});
  const freshApi = await openApi(owner, fresh.baseURL);
  expect((await accountSummary(freshApi)).drawings).toEqual({});
  const session = await openSession(owner, { baseURL: fresh.baseURL });
  const importPage = await session.newPage();
  await importPage.goto("/settings");
  await importPage.getByText("Advanced", { exact: true }).click();
  await importPage.locator("#settings-import-backup").setInputFiles(backup);
  await importPage.getByRole("button", { name: "Import", exact: true }).click();
  await expect(
    importPage.getByRole("heading", { name: "Backup Imported" }),
  ).toBeVisible();

  const restored = await accountSummary(freshApi);
  expect
    .soft(namesOf(restored), "names and folders")
    .toEqual(namesOf(expected));
  expect(withoutNames(restored), "scenes, images and history").toEqual(
    withoutNames(expected),
  );

  const tab = await session.openTab("seed-photo");
  await tab.zoomToFit();
  await expectPainted(tab, "seed-image", "the restored image is painted");
});

test("a scheduled database backup and a pre-upgrade copy can both be rolled back to", async ({
  newDatabase,
  openApi,
  startStack,
}) => {
  test.skip(
    PROVIDER !== "sqlite",
    "file backups only exist for SQLite installs",
  );
  const databaseUrl = newDatabase();
  await seedOldRelease(databaseUrl, V0_6_9);
  const directory = path.dirname(databaseFile(databaseUrl));
  const preUpgradeCopy = path.join(directory, "before-upgrade.db");
  fs.copyFileSync(databaseFile(databaseUrl), preUpgradeCopy);
  const preUpgradeHash = sha256(fs.readFileSync(preUpgradeCopy));

  const backupDirectory = path.join(directory, "scheduled");
  const upgraded = await startStack({
    databaseUrl,
    seedUsers: false,
    env: { BACKUP_SCHEDULE: "* * * * * *", BACKUP_DIR: backupDirectory },
  });
  const api = await openApi(owner, upgraded.baseURL);
  await api.putScene("seed-architecture", (elements) => elements.slice(0, 10));
  await api.json("DELETE", "/drawings/seed-trashed");
  const afterEdits = await accountSummary(api);
  expect(afterEdits).not.toEqual(seededSummary());

  const editedAt = Date.now();
  let scheduledBackup = "";
  await expect
    .poll(() => {
      const newest = fs.existsSync(backupDirectory)
        ? fs
            .readdirSync(backupDirectory)
            .filter((name) => name.endsWith(".db"))
            .sort()
            .at(-1)
        : undefined;
      if (!newest) return false;
      scheduledBackup = path.join(backupDirectory, newest);
      return fs.statSync(scheduledBackup).mtimeMs > editedAt + 1_000;
    })
    .toBe(true);
  const scheduledCopy = path.join(directory, "scheduled-copy.db");
  fs.copyFileSync(scheduledBackup, scheduledCopy);
  await upgraded.stop();

  const fromSchedule = await startStack({
    databaseUrl: `file:${scheduledCopy}`,
    seedUsers: false,
  });
  expect(
    await accountSummary(await openApi(owner, fromSchedule.baseURL)),
  ).toEqual(afterEdits);

  expect(sha256(fs.readFileSync(preUpgradeCopy))).toBe(preUpgradeHash);
  const rolledBack = await startStack({
    databaseUrl: `file:${preUpgradeCopy}`,
    seedUsers: false,
  });
  expect(
    await accountSummary(await openApi(owner, rolledBack.baseURL)),
  ).toEqual(seededSummary());
});
