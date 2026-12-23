/**
 * Default style for new shapes: the board default lives in the drawing's
 * appState (`defaultElementStyle`) and the personal default in user
 * preferences. Both are validated with one schema, and an ordinary scene save
 * that omits the key (an editor tab opened before the default was set, or an
 * API client sending a fresh appState) must never erase the board default.
 */
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import request from "supertest";
import jwt from "jsonwebtoken";
import JSZip from "jszip";
import { PrismaClient } from "../generated/client";
import { config } from "../config";
import { sanitizeDrawingData } from "../security";
import { cleanupTestDb, getTestPrisma, setupTestDb } from "./testUtils";

const architectStyle = {
  strokeColor: "#1971c2",
  backgroundColor: "transparent",
  fillStyle: "solid",
  strokeWidth: 1,
  strokeStyle: "dashed",
  roughness: 0,
  roundness: "sharp",
  fontFamily: 6,
  fontSize: 20,
};

describe("default element style validation", () => {
  const sanitizeAppState = (appState: Record<string, unknown>) =>
    sanitizeDrawingData({ elements: [], appState }).appState;

  it("accepts a full style and keeps it on the board appState", () => {
    expect(
      sanitizeAppState({
        viewBackgroundColor: "#ffffff",
        defaultElementStyle: architectStyle,
      }).defaultElementStyle,
    ).toEqual(architectStyle);
  });

  it.each([
    ["#abc"],
    ["#ffc9c980"],
    ["transparent"],
    ["red"],
    ["rgb(25, 113, 194)"],
    ["hsla(210 50% 40% / 0.5)"],
  ])("accepts the color %s", (color) => {
    expect(
      sanitizeAppState({ defaultElementStyle: { strokeColor: color } })
        .defaultElementStyle,
    ).toEqual({ strokeColor: color });
  });

  it.each([
    ["an unknown field", { strokeColor: "#000000", opacity: 50 }],
    ["markup in a color", { strokeColor: "<script>" }],
    ["a CSS url color", { backgroundColor: "url(https://x.test/a.png)" }],
    ["a 5-digit hex color", { strokeColor: "#12345" }],
    ["an unknown fill style", { fillStyle: "dots" }],
    ["roughness above 2", { roughness: 3 }],
    ["a fractional roughness", { roughness: 1.5 }],
    ["an unknown roundness", { roundness: "pill" }],
    ["an unknown stroke style", { strokeStyle: "wavy" }],
    ["a zero stroke width", { strokeWidth: 0 }],
    ["a font family name", { fontFamily: "Comic Sans" }],
    ["a huge font size", { fontSize: 100000 }],
    ["a non-object style", "sloppy"],
    ["an empty style (only null clears)", {}],
  ])("rejects %s", (_label, style) => {
    expect(() =>
      sanitizeAppState({ defaultElementStyle: style as any }),
    ).toThrow();
  });
});

describe("board and personal default element style", () => {
  let prisma: PrismaClient;
  let app: any;
  let agent: any;
  let ownerId: string;
  let token: string;
  let csrfHeader: string;
  let csrfToken: string;
  const userAgent = "vitest-default-element-style";

  beforeAll(async () => {
    setupTestDb();
    prisma = getTestPrisma();
    ({ app } = await import("../index"));
    agent = request.agent(app);
  });

  beforeEach(async () => {
    await cleanupTestDb(prisma);
    await prisma.systemConfig.upsert({
      where: { id: "default" },
      update: { authEnabled: true },
      create: { id: "default", authEnabled: true },
    });
    const owner = await prisma.user.upsert({
      where: { email: "default-style@test.local" },
      update: { preferences: null },
      create: {
        email: "default-style@test.local",
        passwordHash: "unused-test-hash",
        name: "Style owner",
        isActive: true,
      },
    });
    ownerId = owner.id;
    token = jwt.sign(
      { userId: owner.id, email: owner.email, type: "access" },
      config.jwtSecret,
      { expiresIn: "1h" },
    );
    const csrf = await agent.get("/csrf-token").set("User-Agent", userAgent);
    csrfHeader = csrf.body.header;
    csrfToken = csrf.body.token;
  });

  afterAll(async () => prisma.$disconnect());

  const authed = (req: any) =>
    req
      .set("User-Agent", userAgent)
      .set("Authorization", `Bearer ${token}`)
      .set(csrfHeader, csrfToken);

  const createDrawing = async (appState: Record<string, unknown>) => {
    const response = await authed(agent.post("/drawings")).send({
      name: "Style board",
      elements: [],
      appState,
    });
    expect(response.status).toBe(200);
    return response.body.id as string;
  };

  const readAppState = async (id: string) => {
    const response = await authed(agent.get(`/drawings/${id}`));
    expect(response.status).toBe(200);
    return response.body.appState as Record<string, unknown>;
  };

  const saveAppState = (
    id: string,
    appState: unknown,
    elements: unknown[] = [],
  ) => authed(agent.put(`/drawings/${id}`)).send({ elements, appState });

  const editedElements = [
    { id: "r1", type: "rectangle", x: 0, y: 0, width: 10, height: 10 },
  ];

  it("stores a board default and returns it on read", async () => {
    const id = await createDrawing({ viewBackgroundColor: "#ffffff" });
    const saved = await saveAppState(id, {
      viewBackgroundColor: "#ffffff",
      defaultElementStyle: architectStyle,
    });
    expect(saved.status).toBe(200);
    expect((await readAppState(id)).defaultElementStyle).toEqual(
      architectStyle,
    );
  });

  it("rejects an invalid board default without changing the drawing", async () => {
    const id = await createDrawing({
      viewBackgroundColor: "#ffffff",
      defaultElementStyle: architectStyle,
    });
    const saved = await saveAppState(id, {
      viewBackgroundColor: "#000000",
      defaultElementStyle: { roughness: 9 },
    });
    expect(saved.status).toBe(400);
    expect(await readAppState(id)).toEqual({
      viewBackgroundColor: "#ffffff",
      defaultElementStyle: architectStyle,
    });
  });

  it("keeps the board default when a stale editor saves without it", async () => {
    const id = await createDrawing({
      viewBackgroundColor: "#ffffff",
      defaultElementStyle: architectStyle,
    });
    const saved = await saveAppState(id, { viewBackgroundColor: "#f8f9fa" });
    expect(saved.status).toBe(200);
    expect(await readAppState(id)).toEqual({
      viewBackgroundColor: "#f8f9fa",
      defaultElementStyle: architectStyle,
    });
  });

  it("keeps the board default through an API client's GET then PUT", async () => {
    const id = await createDrawing({
      viewBackgroundColor: "#ffffff",
      gridSize: 20,
      defaultElementStyle: architectStyle,
    });
    const appState = await readAppState(id);
    const saved = await saveAppState(id, { ...appState, gridSize: null });
    expect(saved.status).toBe(200);
    expect((await readAppState(id)).defaultElementStyle).toEqual(
      architectStyle,
    );
  });

  it("clears the board default only when null is sent", async () => {
    const id = await createDrawing({
      viewBackgroundColor: "#ffffff",
      defaultElementStyle: architectStyle,
    });
    const cleared = await saveAppState(id, {
      viewBackgroundColor: "#ffffff",
      defaultElementStyle: null,
    });
    expect(cleared.status).toBe(200);
    expect(await readAppState(id)).toEqual({ viewBackgroundColor: "#ffffff" });

    // A later save without the key does not bring it back.
    await saveAppState(id, { viewBackgroundColor: "#ffffff" });
    expect(await readAppState(id)).toEqual({ viewBackgroundColor: "#ffffff" });
  });

  const restoreOldestSnapshot = async (id: string) => {
    const [oldest] = await prisma.drawingSnapshot.findMany({
      where: { drawingId: id },
      orderBy: { version: "asc" },
    });
    expect(oldest).toBeDefined();
    const restored = await authed(
      agent.post(`/drawings/${id}/history/${oldest.id}/restore`),
    );
    expect(restored.status).toBe(200);
  };

  it("keeps the current board default when history is restored", async () => {
    const cartoonStyle = { roughness: 2, strokeColor: "#e03131" };
    // The first save snapshots the board while it still has the architect
    // default; the restore brings that scene back but not its default.
    const id = await createDrawing({
      viewBackgroundColor: "#ffffff",
      defaultElementStyle: architectStyle,
    });
    const saved = await saveAppState(
      id,
      {
        viewBackgroundColor: "#f8f9fa",
        defaultElementStyle: cartoonStyle,
      },
      editedElements,
    );
    expect(saved.status).toBe(200);
    await restoreOldestSnapshot(id);
    expect(await readAppState(id)).toEqual({
      viewBackgroundColor: "#ffffff",
      defaultElementStyle: cartoonStyle,
    });
  });

  it("does not bring back a cleared board default when history is restored", async () => {
    const id = await createDrawing({
      viewBackgroundColor: "#ffffff",
      defaultElementStyle: architectStyle,
    });
    const saved = await saveAppState(
      id,
      {
        viewBackgroundColor: "#ffffff",
        defaultElementStyle: null,
      },
      editedElements,
    );
    expect(saved.status).toBe(200);
    await restoreOldestSnapshot(id);
    expect(await readAppState(id)).toEqual({ viewBackgroundColor: "#ffffff" });
  });

  it("copies the board default to a duplicated board", async () => {
    const id = await createDrawing({
      viewBackgroundColor: "#ffffff",
      defaultElementStyle: architectStyle,
    });
    const duplicate = await authed(agent.post(`/drawings/${id}/duplicate`));
    expect(duplicate.status).toBe(200);
    expect(duplicate.body.appState.defaultElementStyle).toEqual(architectStyle);
  });

  it("rejects an empty board default instead of treating it as a clear", async () => {
    const id = await createDrawing({
      viewBackgroundColor: "#ffffff",
      defaultElementStyle: architectStyle,
    });
    const saved = await saveAppState(id, {
      viewBackgroundColor: "#ffffff",
      defaultElementStyle: {},
    });
    expect(saved.status).toBe(400);
    expect((await readAppState(id)).defaultElementStyle).toEqual(
      architectStyle,
    );
  });

  it("does not let a view-only collaborator set or clear the board default", async () => {
    const id = await createDrawing({
      viewBackgroundColor: "#ffffff",
      defaultElementStyle: architectStyle,
    });
    const viewer = await prisma.user.upsert({
      where: { email: "default-style-viewer@test.local" },
      update: {},
      create: {
        email: "default-style-viewer@test.local",
        passwordHash: "unused-test-hash",
        name: "Style viewer",
        isActive: true,
      },
    });
    await prisma.drawingPermission.create({
      data: {
        drawingId: id,
        granteeUserId: viewer.id,
        permission: "view",
        createdByUserId: ownerId,
      },
    });
    const viewerToken = jwt.sign(
      { userId: viewer.id, email: viewer.email, type: "access" },
      config.jwtSecret,
      { expiresIn: "1h" },
    );
    const viewerSave = (style: unknown) =>
      agent
        .put(`/drawings/${id}`)
        .set("User-Agent", userAgent)
        .set("Authorization", `Bearer ${viewerToken}`)
        .set(csrfHeader, csrfToken)
        .send({
          elements: [],
          appState: {
            viewBackgroundColor: "#ffffff",
            defaultElementStyle: style,
          },
        });

    expect((await viewerSave({ roughness: 2 })).status).not.toBe(200);
    expect((await viewerSave(null)).status).not.toBe(200);
    expect((await readAppState(id)).defaultElementStyle).toEqual(
      architectStyle,
    );
  });

  const importBackup = async (id: string, appState: unknown) => {
    const zip = new JSZip();
    zip.file(
      "excalidash.manifest.json",
      JSON.stringify({
        format: "excalidash",
        formatVersion: 1,
        exportedAt: new Date().toISOString(),
        unorganizedFolder: "Unorganized",
        collections: [],
        drawings: [
          {
            id,
            name: "Restored backup",
            version: 1,
            collectionId: null,
            filePath: "Unorganized/drawing.excalidraw",
          },
        ],
      }),
    );
    zip.file(
      "Unorganized/drawing.excalidraw",
      JSON.stringify({ elements: [], appState, files: {} }),
    );
    return authed(agent.post("/import/excalidash")).attach(
      "archive",
      await zip.generateAsync({ type: "nodebuffer" }),
      "backup.excalidash",
    );
  };

  it("replaces an existing board default with the one in a backup import", async () => {
    const backupStyle = { roughness: 2, fontFamily: 8 };
    const id = await createDrawing({
      viewBackgroundColor: "#ffffff",
      defaultElementStyle: architectStyle,
    });
    const imported = await importBackup(id, {
      viewBackgroundColor: "#ffffff",
      defaultElementStyle: backupStyle,
    });
    expect(imported.status).toBe(200);
    expect((await readAppState(id)).defaultElementStyle).toEqual(backupStyle);

    // A backup taken before a default existed restores that state too.
    expect(
      (await importBackup(id, { viewBackgroundColor: "#ffffff" })).status,
    ).toBe(200);
    expect(await readAppState(id)).toEqual({ viewBackgroundColor: "#ffffff" });
  });

  it("rejects a backup import with an invalid board default", async () => {
    const id = await createDrawing({
      viewBackgroundColor: "#ffffff",
      defaultElementStyle: architectStyle,
    });
    const imported = await importBackup(id, {
      viewBackgroundColor: "#ffffff",
      defaultElementStyle: { roughness: 9 },
    });
    expect(imported.status).toBe(400);
    expect((await readAppState(id)).defaultElementStyle).toEqual(
      architectStyle,
    );
  });

  it("stores, rejects and resets the personal default in preferences", async () => {
    const save = (body: unknown) =>
      authed(agent.put("/auth/preferences")).send(body);

    const saved = await save({ defaultElementStyle: architectStyle });
    expect(saved.status).toBe(200);
    let fetched = await authed(agent.get("/auth/preferences"));
    expect(fetched.body.preferences.defaultElementStyle).toEqual(
      architectStyle,
    );

    expect(
      (await save({ defaultElementStyle: { strokeColor: "javascript:1" } }))
        .status,
    ).toBe(400);
    expect(
      (await save({ defaultElementStyle: { fontSize: 20, extra: true } }))
        .status,
    ).toBe(400);
    expect((await save({ defaultElementStyle: {} })).status).toBe(400);
    fetched = await authed(agent.get("/auth/preferences"));
    expect(fetched.body.preferences.defaultElementStyle).toEqual(
      architectStyle,
    );

    expect((await save({ defaultElementStyle: null })).status).toBe(200);
    fetched = await authed(agent.get("/auth/preferences"));
    expect(fetched.body.preferences.defaultElementStyle ?? null).toBeNull();
    const stored = await prisma.user.findUniqueOrThrow({
      where: { id: ownerId },
    });
    expect(JSON.parse(stored.preferences!).defaultElementStyle ?? null).toBe(
      null,
    );
  });
});
