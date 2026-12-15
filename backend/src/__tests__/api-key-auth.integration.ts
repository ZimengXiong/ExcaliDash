import { afterAll, beforeAll, describe, expect, it } from "vitest";
import request from "supertest";
import bcrypt from "bcrypt";
import { PrismaClient } from "../generated/client";
import { generateApiKey, serializeApiKeyScopes } from "../auth/apiKeys";
import { getTestPrisma, setupTestDb } from "./testUtils";

type ApiKeyFixture = {
  id: string;
  token: string;
};

async function createApiKeyFixture(
  prisma: PrismaClient,
  userId: string,
  name: string,
): Promise<ApiKeyFixture> {
  const generated = generateApiKey();
  const apiKey = await prisma.apiKey.create({
    data: {
      userId,
      name,
      keyId: generated.keyId,
      tokenHash: generated.tokenHash,
      prefix: generated.prefix,
      scopes: serializeApiKeyScopes(),
    },
    select: { id: true },
  });

  return { id: apiKey.id, token: generated.token };
}

describe("API key authentication", () => {
  let prisma: PrismaClient;
  let app: any;
  let userId: string;
  let apiKeyId: string;
  let apiKeyToken: string;
  let adminApiKeyToken: string;

  beforeAll(async () => {
    setupTestDb();
    prisma = getTestPrisma();
    ({ app } = await import("../index"));

    await prisma.systemConfig.upsert({
      where: { id: "default" },
      update: { authEnabled: true, registrationEnabled: false },
      create: { id: "default", authEnabled: true, registrationEnabled: false },
    });

    const passwordHash = await bcrypt.hash("password123", 10);
    const user = await prisma.user.create({
      data: {
        email: "api-key-user@test.local",
        passwordHash,
        name: "API Key User",
        role: "USER",
        isActive: true,
      },
      select: { id: true },
    });
    userId = user.id;

    const apiKeyFixture = await createApiKeyFixture(
      prisma,
      userId,
      "Obsidian automation",
    );
    apiKeyToken = apiKeyFixture.token;
    apiKeyId = apiKeyFixture.id;

    const adminUser = await prisma.user.create({
      data: {
        email: "api-key-admin@test.local",
        passwordHash,
        name: "API Key Admin",
        role: "ADMIN",
        isActive: true,
      },
      select: { id: true },
    });
    const adminApiKeyFixture = await createApiKeyFixture(
      prisma,
      adminUser.id,
      "Admin automation",
    );
    adminApiKeyToken = adminApiKeyFixture.token;
  });

  afterAll(async () => {
    await prisma.$disconnect();
  });

  it("accepts API key bearer auth for write API requests without CSRF", async () => {
    const response = await request(app)
      .post("/collections")
      .set("Authorization", `Bearer ${apiKeyToken}`)
      .send({ name: "Automation" });

    expect(response.status).toBe(200);
    expect(response.body?.name).toBe("Automation");
    expect(response.body?.userId).toBe(userId);

    const stored = await prisma.apiKey.findUnique({ where: { id: apiKeyId } });
    expect(stored?.lastUsedAt).toBeInstanceOf(Date);
  });

  it("accepts API key bearer auth for allowed read routes", async () => {
    const collectionsResponse = await request(app)
      .get("/collections")
      .set("Authorization", `Bearer ${apiKeyToken}`);
    const drawingsResponse = await request(app)
      .get("/drawings")
      .set("Authorization", `Bearer ${apiKeyToken}`);

    expect(collectionsResponse.status).toBe(200);
    expect(drawingsResponse.status).toBe(200);
  });

  it("rejects API key management with API key auth", async () => {
    const response = await request(app)
      .get("/auth/api-keys")
      .set("Authorization", `Bearer ${apiKeyToken}`);

    expect(response.status).toBe(403);
  });

  it("rejects admin actions with admin-owned API key auth", async () => {
    const response = await request(app)
      .get("/auth/users")
      .set("Authorization", `Bearer ${adminApiKeyToken}`)
      .send();

    expect(response.status).toBe(403);
  });

  it("rejects API key access to drawing permission subroutes", async () => {
    const response = await request(app)
      .post("/drawings/drawing-1/permissions")
      .set("Authorization", `Bearer ${apiKeyToken}`)
      .send({ granteeUserId: "user-2", permission: "view" });

    expect(response.status).toBe(403);
  });

  it("does not expose removed agent routes to account-wide keys", async () => {
    for (const route of ["summary", "elements", "ops"]) {
      const response = await request(app)
        .get(`/drawings/drawing-1/${route}`)
        .set("Authorization", `Bearer ${apiKeyToken}`);

      expect(response.status).toBe(404);
    }
    const response = await request(app)
      .post("/drawings/drawing-1/ops")
      .set("Authorization", `Bearer ${apiKeyToken}`)
      .send({ ops: [] });
    expect(response.status).toBe(404);
  });

  it("never promotes legacy drawing-scoped keys to account access", async () => {
    const drawing = await prisma.drawing.create({
      data: {
        name: "Legacy token drawing",
        userId,
        elements: "[]",
        appState: "{}",
      },
    });
    const fixture = await createApiKeyFixture(prisma, userId, "Legacy agent");
    await prisma.apiKey.update({
      where: { id: fixture.id },
      data: { drawingId: drawing.id },
    });

    const response = await request(app)
      .get("/drawings")
      .set("Authorization", `Bearer ${fixture.token}`);

    expect(response.status).toBe(403);
    expect(response.body.message).toContain("Drawing-scoped tokens");
  });

  it("stores only hashed API keys and metadata", async () => {
    const stored = await prisma.apiKey.findUnique({ where: { id: apiKeyId } });

    expect(stored?.tokenHash).toBeTruthy();
    expect(stored?.tokenHash).not.toBe(apiKeyToken);
    expect(stored?.keyId).not.toBe(apiKeyToken);
    expect(stored?.prefix).toBe(apiKeyToken.slice(0, 16));
  });

  it("accepts API key bearer auth for reading drawing files", async () => {
    const drawing = await prisma.drawing.create({
      data: {
        name: "Drawing with image",
        userId,
        elements: "[]",
        appState: "{}",
      },
    });
    const pngBytes = Buffer.from("89504e470d0a1a0a", "hex");
    await prisma.drawingFile.create({
      data: {
        drawingId: drawing.id,
        fileId: "file-abc-123",
        mimeType: "image/png",
        sizeBytes: pngBytes.length,
        storage: "db",
        s3Key: null,
        data: pngBytes,
      },
    });

    const okResponse = await request(app)
      .get(`/files/${drawing.id}/file-abc-123`)
      .set("Authorization", `Bearer ${apiKeyToken}`);
    expect(okResponse.status).toBe(200);
    expect(okResponse.headers["content-type"]).toContain("image/png");
    expect(Buffer.from(okResponse.body)).toEqual(pngBytes);

    // Another user's API key cannot read a private drawing's file.
    const otherUserResponse = await request(app)
      .get(`/files/${drawing.id}/file-abc-123`)
      .set("Authorization", `Bearer ${adminApiKeyToken}`);
    expect(otherUserResponse.status).toBe(404);

    // Non-file-content endpoints under /files remain forbidden for API keys.
    const configResponse = await request(app)
      .get("/files/config")
      .set("Authorization", `Bearer ${apiKeyToken}`);
    expect(configResponse.status).toBe(403);
  });

  it("rejects API key file read without drawings:read scope", async () => {
    const drawing = await prisma.drawing.create({
      data: {
        name: "Scoped file drawing",
        userId,
        elements: "[]",
        appState: "{}",
      },
    });
    const pngBytes = Buffer.from("89504e470d0a1a0a", "hex");
    await prisma.drawingFile.create({
      data: {
        drawingId: drawing.id,
        fileId: "file-scope-check",
        mimeType: "image/png",
        sizeBytes: pngBytes.length,
        storage: "db",
        s3Key: null,
        data: pngBytes,
      },
    });
    const collectionsOnly = await createApiKeyFixture(
      prisma,
      userId,
      "Collections only",
    );
    await prisma.apiKey.update({
      where: { id: collectionsOnly.id },
      data: { scopes: JSON.stringify(["collections:read"]) },
    });

    const response = await request(app)
      .get(`/files/${drawing.id}/file-scope-check`)
      .set("Authorization", `Bearer ${collectionsOnly.token}`);
    expect(response.status).toBe(404);
  });

  it("rejects invalid API keys", async () => {
    const response = await request(app)
      .post("/collections")
      .set("Authorization", "Bearer exd_invalid_invalid")
      .send({ name: "Invalid" });

    expect(response.status).toBe(401);
  });

  it("rejects revoked API keys", async () => {
    await prisma.apiKey.update({
      where: { id: apiKeyId },
      data: { revokedAt: new Date() },
    });

    const response = await request(app)
      .post("/collections")
      .set("Authorization", `Bearer ${apiKeyToken}`)
      .send({ name: "Revoked" });

    expect(response.status).toBe(401);
  });
});
