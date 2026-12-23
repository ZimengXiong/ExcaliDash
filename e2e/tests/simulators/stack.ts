import { execFile, spawn, type ChildProcess } from "node:child_process";
import { randomBytes } from "node:crypto";
import fs from "node:fs";
import { createRequire } from "node:module";
import net from "node:net";
import os from "node:os";
import path from "node:path";
import { promisify } from "node:util";

const run = promisify(execFile);

export const APP_ROOT = path.resolve(
  process.env.SIM_APP_ROOT || path.join(__dirname, "../../.."),
);
const BACKEND_ROOT = path.join(APP_ROOT, "backend");
const FRONTEND_ROOT = path.join(APP_ROOT, "frontend");
const externalDatabaseUrl = process.env.DATABASE_URL || "";

export type Provider = "sqlite" | "postgresql";
export const PROVIDER: Provider = /^postgres(ql)?:/i.test(externalDatabaseUrl)
  ? "postgresql"
  : "sqlite";

export type SimUser = {
  id: string;
  email: string;
  username: string;
  name: string;
  password: string;
  role: "ADMIN" | "USER";
};

export const owner: SimUser = {
  id: "sim-owner",
  email: "sim-owner@example.test",
  username: "simowner",
  name: "Olive Owner",
  password: "Owner-Sim-Password-123!",
  role: "ADMIN",
};

export const editor: SimUser = {
  id: "sim-editor",
  email: "sim-editor@example.test",
  username: "simeditor",
  name: "Eddie Editor",
  password: "Editor-Sim-Password-123!",
  role: "USER",
};

export type Database = {
  $queryRawUnsafe<T = any[]>(sql: string, ...params: unknown[]): Promise<T>;
  $executeRawUnsafe(sql: string, ...params: unknown[]): Promise<number>;
  $disconnect(): Promise<void>;
  [model: string]: any;
};

export type StackOptions = {
  authMode?: "local" | "hybrid" | "oidc_enforced";
  databaseUrl?: string;
  env?: Record<string, string>;
  envFrom?: (urls: { baseURL: string }) => Record<string, string>;
  seedUsers?: boolean;
};

export type Stack = {
  baseURL: string;
  backendURL: string;
  databaseUrl: string;
  directory: string;
  backendLog(): string;
  restartBackend(): Promise<void>;
  stop(): Promise<void>;
};

export const runningStacks = new Set<Stack>();

const baseEnv = (): Record<string, string> => {
  const env: Record<string, string> = {};
  for (const key of ["PATH", "HOME", "TMPDIR", "LANG"]) {
    const value = process.env[key];
    if (value) env[key] = value;
  }
  return env;
};

export const frontendBundle = (): string => {
  const directory = process.env.SIM_FRONTEND_BUNDLE;
  if (!directory) throw new Error("Simulator global setup did not run");
  return directory;
};

export const temporaryDirectory = (label: string): string =>
  fs.mkdtempSync(path.join(os.tmpdir(), `excalidash-sim-${label}-`));

const providerSchema = (provider: Provider): string =>
  fs
    .readFileSync(path.join(BACKEND_ROOT, "prisma/schema.prisma"), "utf8")
    .replace(
      /(datasource\s+db\s*{[\s\S]*?provider\s*=\s*)(?:env\("[^"]*"\)|"[^"]*")/,
      `$1"${provider}"`,
    );

const prisma = (args: string[], databaseUrl?: string) =>
  run(
    process.execPath,
    [path.join(BACKEND_ROOT, "node_modules/prisma/build/index.js"), ...args],
    {
      cwd: BACKEND_ROOT,
      env: { ...baseEnv(), DATABASE_URL: databaseUrl ?? "file:unused.db" },
    },
  );

export const generatePrismaClient = async (
  provider: Provider,
): Promise<void> => {
  const generated = path.join(
    BACKEND_ROOT,
    "src/generated/client/schema.prisma",
  );
  const schema = providerSchema(provider);
  const collapse = (text: string) => text.replace(/\s+/g, " ").trim();
  if (
    fs.existsSync(generated) &&
    collapse(fs.readFileSync(generated, "utf8")) === collapse(schema)
  ) {
    return;
  }
  const temporary = path.join(BACKEND_ROOT, "prisma/simulators.prisma.tmp");
  fs.writeFileSync(temporary, schema);
  try {
    await prisma(["generate", "--schema", temporary]);
  } finally {
    fs.rmSync(temporary, { force: true });
  }
};

export const buildFrontend = async (directory: string): Promise<void> => {
  const env = {
    ...baseEnv(),
    NODE_ENV: "development",
    VITE_API_URL: "/api",
  };
  await run(
    process.execPath,
    ["scripts/copy-excalidraw-assets.mjs", "--public"],
    { cwd: FRONTEND_ROOT, env },
  );
  await run(
    process.execPath,
    [
      "node_modules/vite/bin/vite.js",
      "build",
      "--mode",
      "development",
      "--outDir",
      directory,
      "--emptyOutDir",
    ],
    { cwd: FRONTEND_ROOT, env, maxBuffer: 64 * 1024 * 1024 },
  );
};

export const openDatabase = (databaseUrl: string): Database => {
  const backendRequire = createRequire(path.join(BACKEND_ROOT, "package.json"));
  const { PrismaClient } = backendRequire("./src/generated/client") as {
    PrismaClient: new (options: unknown) => Database;
  };
  return new PrismaClient({ datasources: { db: { url: databaseUrl } } });
};

export const withDatabase = async <T>(
  databaseUrl: string,
  use: (database: Database) => Promise<T>,
): Promise<T> => {
  const database = openDatabase(databaseUrl);
  try {
    return await use(database);
  } finally {
    await database.$disconnect();
  }
};

const schemaName = (databaseUrl: string): string =>
  new URL(databaseUrl).searchParams.get("schema") || "";

export const createDatabaseUrl = (directory: string): string => {
  if (PROVIDER === "sqlite") {
    return `file:${path.join(directory, "simulator.db")}`;
  }
  const url = new URL(externalDatabaseUrl);
  url.searchParams.set("schema", `sim_${randomBytes(6).toString("hex")}`);
  url.searchParams.set("connection_limit", "10");
  return url.toString();
};

export const dropDatabase = async (databaseUrl: string): Promise<void> => {
  if (PROVIDER === "sqlite") return;
  const name = schemaName(databaseUrl);
  if (!/^sim_[0-9a-f]{12}$/.test(name)) {
    throw new Error(`Refusing to drop schema "${name}"`);
  }
  await withDatabase(databaseUrl, (database) =>
    database.$executeRawUnsafe(`DROP SCHEMA IF EXISTS "${name}" CASCADE`),
  );
};

export const migrationNames = (): string[] =>
  fs
    .readdirSync(path.join(BACKEND_ROOT, "prisma/migrations", PROVIDER))
    .filter((name) => /^\d{14}_/.test(name))
    .sort();

export const migrateTo = async (
  databaseUrl: string,
  lastMigration: string,
): Promise<void> => {
  const names = migrationNames();
  if (!names.includes(lastMigration)) {
    throw new Error(`Unknown migration ${lastMigration}`);
  }
  const source = path.join(BACKEND_ROOT, "prisma/migrations", PROVIDER);
  const workspace = temporaryDirectory("migrations");
  try {
    const schema = path.join(workspace, "schema.prisma");
    fs.writeFileSync(schema, providerSchema(PROVIDER));
    fs.mkdirSync(path.join(workspace, "migrations"));
    for (const name of [
      "migration_lock.toml",
      ...names.filter((name) => name <= lastMigration),
    ]) {
      fs.cpSync(
        path.join(source, name),
        path.join(workspace, "migrations", name),
        { recursive: true },
      );
    }
    await prisma(["migrate", "deploy", "--schema", schema], databaseUrl);
  } finally {
    fs.rmSync(workspace, { recursive: true, force: true });
  }
};

const migrateToLatest = (databaseUrl: string) =>
  run(process.execPath, ["scripts/predev-migrate.cjs"], {
    cwd: BACKEND_ROOT,
    env: {
      ...baseEnv(),
      DATABASE_URL: databaseUrl,
      DATABASE_PROVIDER: PROVIDER,
    },
  });

export const hashPassword = (password: string): Promise<string> => {
  const backendRequire = createRequire(path.join(BACKEND_ROOT, "package.json"));
  const bcrypt = backendRequire("bcrypt") as {
    hash(value: string, rounds: number): Promise<string>;
  };
  return bcrypt.hash(password, 4);
};

const seedLocalUsers = (databaseUrl: string) =>
  withDatabase(databaseUrl, async (database) => {
    const systemConfig = {
      authEnabled: true,
      authOnboardingCompleted: true,
      registrationEnabled: false,
      authLoginRateLimitEnabled: false,
    };
    await database.systemConfig.upsert({
      where: { id: "default" },
      update: systemConfig,
      create: { id: "default", ...systemConfig },
    });
    for (const { password, ...user } of [owner, editor]) {
      const data = { ...user, passwordHash: await hashPassword(password) };
      await database.user.upsert({
        where: { id: user.id },
        update: data,
        create: data,
      });
    }
  });

const freePort = (): Promise<number> =>
  new Promise((resolve, reject) => {
    const server = net.createServer();
    server.once("error", reject);
    server.listen(0, "127.0.0.1", () => {
      const { port } = server.address() as net.AddressInfo;
      server.close(() => resolve(port));
    });
  });

const waitForHttp = async (
  url: string,
  child: ChildProcess,
  log: () => string,
): Promise<void> => {
  const deadline = Date.now() + 90_000;
  while (Date.now() < deadline) {
    if (child.exitCode !== null) break;
    try {
      if ((await fetch(url)).ok) return;
    } catch {}
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  throw new Error(`${url} did not become ready\n${log()}`);
};

const stopProcess = (child: ChildProcess): Promise<void> =>
  new Promise((resolve) => {
    if (child.exitCode !== null || child.signalCode !== null) return resolve();
    const timer = setTimeout(() => child.kill("SIGKILL"), 12_000);
    child.once("exit", () => {
      clearTimeout(timer);
      resolve();
    });
    child.kill("SIGTERM");
  });

export const launchStack = async (
  options: StackOptions = {},
): Promise<Stack> => {
  const directory = temporaryDirectory("stack");
  const databaseUrl = options.databaseUrl ?? createDatabaseUrl(directory);
  const ownsDatabase = options.databaseUrl === undefined;
  const [frontendPort, backendPort] = [await freePort(), await freePort()];
  const baseURL = `http://127.0.0.1:${frontendPort}`;
  const backendURL = `http://127.0.0.1:${backendPort}`;
  const logFile = path.join(directory, "server.log");
  const log = () =>
    fs.existsSync(logFile) ? fs.readFileSync(logFile, "utf8") : "";
  const children = new Set<ChildProcess>();
  const killAll = () => children.forEach((child) => child.kill("SIGKILL"));
  process.once("exit", killAll);

  const start = (
    args: string[],
    cwd: string,
    env: Record<string, string>,
  ): ChildProcess => {
    const output = fs.openSync(logFile, "a");
    const child = spawn(process.execPath, args, {
      cwd,
      env: { ...baseEnv(), ...env },
      stdio: ["ignore", output, output],
    });
    fs.closeSync(output);
    children.add(child);
    child.once("exit", () => children.delete(child));
    return child;
  };

  const startBackend = async () => {
    const child = start(
      ["--require", "ts-node/register/transpile-only", "src/index.ts"],
      BACKEND_ROOT,
      {
        NODE_ENV: "development",
        DATABASE_URL: databaseUrl,
        DATABASE_PROVIDER: PROVIDER,
        PORT: String(backendPort),
        BACKEND_HOST: "127.0.0.1",
        FRONTEND_URL: baseURL,
        AUTH_MODE: options.authMode ?? "local",
        CSRF_MAX_REQUESTS: "100000",
        RATE_LIMIT_MAX_REQUESTS: "100000",
        CSRF_SECRET: "simulator-csrf-secret",
        JWT_SECRET: "simulator-jwt-secret-that-is-long-enough",
        UPDATE_CHECK_OUTBOUND: "false",
        BACKUP_DIR: path.join(directory, "backups"),
        S3_BUCKET: "",
        ...options.env,
        ...options.envFrom?.({ baseURL }),
      },
    );
    await waitForHttp(`${backendURL}/health`, child, log);
    return child;
  };

  let stack: Stack | undefined;
  const cleanUp = async () => {
    if (stack) runningStacks.delete(stack);
    process.off("exit", killAll);
    await Promise.all([...children].map(stopProcess));
    if (ownsDatabase) await dropDatabase(databaseUrl);
    fs.rmSync(directory, { recursive: true, force: true });
  };

  try {
    await migrateToLatest(databaseUrl);
    if (options.seedUsers !== false) await seedLocalUsers(databaseUrl);
    let backend = await startBackend();
    const frontend = start(
      [
        "node_modules/vite/bin/vite.js",
        "preview",
        "--mode",
        "development",
        "--outDir",
        frontendBundle(),
        "--host",
        "127.0.0.1",
        "--port",
        String(frontendPort),
        "--strictPort",
      ],
      FRONTEND_ROOT,
      { VITE_DEV_BACKEND_URL: backendURL },
    );
    await waitForHttp(`${baseURL}/api/health`, frontend, log);
    stack = {
      baseURL,
      backendURL,
      databaseUrl,
      directory,
      backendLog: log,
      restartBackend: async () => {
        await stopProcess(backend);
        await migrateToLatest(databaseUrl);
        backend = await startBackend();
      },
      stop: cleanUp,
    };
    runningStacks.add(stack);
    return stack;
  } catch (error) {
    await cleanUp();
    throw error;
  }
};
