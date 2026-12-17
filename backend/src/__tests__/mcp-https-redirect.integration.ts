import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import type { AddressInfo } from "net";
import type { Server } from "http";
import bcrypt from "bcrypt";
import { PrismaClient } from "../generated/client";
import { generateApiKey, serializeApiKeyScopes } from "../auth/apiKeys";
import { getTestPrisma, setupTestDb } from "./testUtils";

// Requires a built MCP module: npm --prefix mcp ci && npm --prefix mcp run build
// In-process rather than startRuntimeServer: ts-node's require hook cannot
// load the ESM MCP module. Hoisted so config sees production settings.
vi.hoisted(() => {
  process.env.NODE_ENV = "production";
  process.env.MCP_ENABLED = "true";
  process.env.ENFORCE_HTTPS_REDIRECT = "true";
  process.env.TRUST_PROXY = "1";
  process.env.FRONTEND_URL = "https://excalidash.example.test";
  process.env.JWT_SECRET = "mcp-https-redirect-test-jwt-secret-0123456789";
  process.env.CSRF_SECRET = "mcp-https-redirect-test-csrf-secret-0123456789";
  process.env.UPDATE_CHECK_OUTBOUND = "false";
  process.env.MAIL_TRANSPORT = "none";
});
const PROTOCOL_VERSION = "2025-06-18";

// Behind a TLS proxy in production the backend redirects plain-HTTP requests
// to the https origin. The MCP endpoint calls the API over plain-HTTP
// loopback; a redirect there drops the Authorization header and every tool
// fails as if the API key were rejected.
describe("Built-in MCP endpoint with the https redirect enforced", () => {
  let prisma: PrismaClient;
  let server: Server;
  let baseUrl: string;
  let token: string;

  beforeAll(async () => {
    setupTestDb();
    prisma = getTestPrisma();
    const { app } = await import("../index");
    await prisma.systemConfig.upsert({
      where: { id: "default" },
      update: { authEnabled: true, registrationEnabled: false },
      create: { id: "default", authEnabled: true, registrationEnabled: false },
    });
    const user = await prisma.user.create({
      data: {
        email: "mcp-https@test.local",
        passwordHash: await bcrypt.hash("password123", 4),
        name: "MCP https",
        role: "USER",
        isActive: true,
      },
      select: { id: true },
    });
    const generated = generateApiKey();
    await prisma.apiKey.create({
      data: {
        userId: user.id,
        name: "MCP https test",
        keyId: generated.keyId,
        tokenHash: generated.tokenHash,
        prefix: generated.prefix,
        scopes: serializeApiKeyScopes(undefined),
      },
    });
    token = generated.token;
    await prisma.drawing.create({
      data: {
        name: "Behind the TLS proxy",
        elements: "[]",
        appState: "{}",
        files: "{}",
        userId: user.id,
      },
    });

    // The test client connects to 127.0.0.1, which is not the public https
    // origin, so a plain-HTTP request there is redirected like in production.
    server = app.listen(0, "127.0.0.1");
    await new Promise<void>((resolve) => server.once("listening", resolve));
    baseUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  });

  afterAll(async () => {
    for (const key of [
      "MCP_ENABLED",
      "ENFORCE_HTTPS_REDIRECT",
      "TRUST_PROXY",
      "FRONTEND_URL",
      "JWT_SECRET",
      "CSRF_SECRET",
      "UPDATE_CHECK_OUTBOUND",
      "MAIL_TRANSPORT",
    ]) {
      delete process.env[key];
    }
    process.env.NODE_ENV = "test";
    if (server) {
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
    await prisma.$disconnect();
  });

  it("redirects plain-HTTP API requests from outside", async () => {
    const response = await fetch(`${baseUrl}/drawings`, {
      redirect: "manual",
    });
    expect(response.status).toBe(302);
    expect(response.headers.get("location")).toBe(
      "https://excalidash.example.test/drawings",
    );
  });

  it("runs list_drawings without the loopback API calls being redirected", async () => {
    // The client reaches /mcp through the TLS proxy.
    const rpc = (body: unknown, headers: Record<string, string> = {}) =>
      fetch(`${baseUrl}/mcp`, {
        method: "POST",
        redirect: "manual",
        headers: {
          "Content-Type": "application/json",
          Accept: "application/json, text/event-stream",
          "X-Forwarded-Proto": "https",
          Authorization: `Bearer ${token}`,
          ...headers,
        },
        body: JSON.stringify(body),
      });

    const init = await rpc({
      jsonrpc: "2.0",
      id: 1,
      method: "initialize",
      params: {
        protocolVersion: PROTOCOL_VERSION,
        capabilities: {},
        clientInfo: { name: "integration-test", version: "0" },
      },
    });
    expect(init.status).toBe(200);
    const session = {
      "mcp-session-id": init.headers.get("mcp-session-id") as string,
      "mcp-protocol-version": PROTOCOL_VERSION,
    };
    await rpc({ jsonrpc: "2.0", method: "notifications/initialized" }, session);

    const call = await rpc(
      {
        jsonrpc: "2.0",
        id: 2,
        method: "tools/call",
        params: { name: "list_drawings", arguments: {} },
      },
      session,
    );
    expect(call.status).toBe(200);
    const payload = (await call.json()) as {
      result?: { content?: Array<{ text?: string }>; isError?: boolean };
    };
    expect(payload.result?.content?.[0]?.text).toContain(
      "Behind the TLS proxy",
    );
    expect(payload.result?.isError).not.toBe(true);
  });
});
