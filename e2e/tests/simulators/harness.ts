import {
  test as base,
  expect,
  request as playwrightRequest,
  type APIRequestContext,
  type APIResponse,
  type Browser,
  type BrowserContext,
  type BrowserContextOptions,
  type Page,
  type TestInfo,
} from "@playwright/test";
import fs from "node:fs";
import {
  createDatabaseUrl,
  dropDatabase,
  editor,
  launchStack,
  owner,
  runningStacks,
  temporaryDirectory,
  type SimUser,
  type Stack,
  type StackOptions,
} from "./stack";
import { EditorTab, liveScene, type SceneElement } from "./editor";

export { expect };

type NetworkEvent = {
  context: string;
  status: number;
  method: string;
  url: string;
};

const OFFLINE_ERROR = /ERR_INTERNET_DISCONNECTED|ERR_NETWORK_CHANGED/;
const OFFLINE_CONSOLE =
  /ERR_INTERNET_DISCONNECTED|ERR_NETWORK_CHANGED|Network Error|Failed to fetch/;
const REACT_WARNING =
  /^Warning:|\bReact\b|hydrat|Each child in a list|act\(\.\.\.\)/i;
const RESOURCE_STATUS = /the server responded with a status of (\d{3})/;

export class ErrorGuard {
  private readonly problems: string[] = [];
  private readonly rejected: NetworkEvent[] = [];
  private readonly allowed: { status: number; url: RegExp }[] = [];
  private readonly allowedConsole: RegExp[] = [];
  private readonly offline = new WeakSet<BrowserContext>();

  allow(status: number, urlPattern: RegExp) {
    this.allowed.push({ status, url: urlPattern });
  }

  allowConsole(pattern: RegExp) {
    this.allowedConsole.push(pattern);
  }

  setOffline(context: BrowserContext, offline: boolean) {
    if (offline) this.offline.add(context);
    else this.offline.delete(context);
  }

  attach(context: BrowserContext, label: string) {
    const isOffline = () => this.offline.has(context);
    context.on("weberror", (event) => {
      const error = event.error();
      this.problems.push(
        `[${label}] pageerror: ${error.stack || error.message}`,
      );
    });
    context.on("console", (message) => {
      const text = message.text();
      const type = message.type();
      if (type !== "error" && !(type === "warning" && REACT_WARNING.test(text)))
        return;
      if (RESOURCE_STATUS.test(text)) return;
      if (isOffline() && OFFLINE_CONSOLE.test(text)) return;
      if (this.allowedConsole.some((pattern) => pattern.test(text))) return;
      this.problems.push(
        `[${label}] console.${type}: ${text} (${message.location().url})`,
      );
    });
    context.on("response", (response) => {
      if (response.status() < 400) return;
      this.rejected.push({
        context: label,
        status: response.status(),
        method: response.request().method(),
        url: response.url(),
      });
    });
    context.on("requestfailed", (request) => {
      const reason = request.failure()?.errorText ?? "unknown";
      if (reason === "net::ERR_ABORTED") return;
      if (isOffline() && OFFLINE_ERROR.test(reason)) return;
      this.problems.push(
        `[${label}] request failed: ${request.method()} ${request.url()} ${reason}`,
      );
    });
    context.on("page", (page) =>
      page.on("crash", () =>
        this.problems.push(`[${label}] page crashed: ${page.url()}`),
      ),
    );
  }

  report(): string[] {
    const responses = this.rejected
      .filter(
        ({ status, url }) =>
          status >= 500 ||
          !this.allowed.some(
            (entry) => entry.status === status && entry.url.test(url),
          ),
      )
      .map(
        ({ context, status, method, url }) =>
          `[${context}] HTTP ${status}: ${method} ${url}`,
      );
    return [...new Set([...this.problems, ...responses])];
  }
}

export type Random = {
  seed: number;
  next(): number;
  int(min: number, max: number): number;
  pick<T>(values: readonly T[]): T;
};

const hash = (text: string): number => {
  let value = 2166136261;
  for (const character of text) {
    value = Math.imul(value ^ character.charCodeAt(0), 16777619);
  }
  return value >>> 0;
};

export const createRandom = (seed: number): Random => {
  let state = seed >>> 0;
  const next = () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let value = state;
    value = Math.imul(value ^ (value >>> 15), value | 1);
    value ^= value + Math.imul(value ^ (value >>> 7), value | 61);
    return ((value ^ (value >>> 14)) >>> 0) / 4294967296;
  };
  const int = (min: number, max: number) =>
    min + Math.floor(next() * (max - min + 1));
  return {
    seed,
    next,
    int,
    pick: (values) => values[int(0, values.length - 1)],
  };
};

export type DrawingRecord = {
  id: string;
  name: string;
  version: number;
  collectionId: string | null;
  elements: SceneElement[];
  appState: Record<string, unknown>;
  files: Record<string, { mimeType?: string; dataURL?: string }>;
};

export class ApiClient {
  private readonly versions = new Map<string, number>();

  constructor(
    readonly request: APIRequestContext,
    readonly baseURL: string,
  ) {}

  url(path: string): string {
    return `${this.baseURL}/api${path}`;
  }

  async send(
    method: "POST" | "PUT" | "PATCH" | "DELETE",
    path: string,
    data?: unknown,
  ): Promise<APIResponse> {
    const response = await this.request.get(this.url("/csrf-token"));
    const csrf = (await response.json()) as { token: string; header?: string };
    return this.request.fetch(this.url(path), {
      method,
      data,
      headers: { [csrf.header || "x-csrf-token"]: csrf.token },
    });
  }

  async json<T = any>(
    method: "GET" | "POST" | "PUT" | "PATCH" | "DELETE",
    path: string,
    data?: unknown,
  ): Promise<T> {
    const response =
      method === "GET"
        ? await this.request.get(this.url(path))
        : await this.send(method, path, data);
    if (!response.ok()) {
      throw new Error(
        `${method} ${path} -> ${response.status()} ${await response.text()}`,
      );
    }
    return (await response.json()) as T;
  }

  signIn({ email, password }: SimUser) {
    return this.json("POST", "/auth/login", { email, password });
  }

  createDrawing(data: {
    name: string;
    elements?: SceneElement[];
    files?: Record<string, unknown>;
    collectionId?: string | null;
  }): Promise<DrawingRecord> {
    return this.json("POST", "/drawings", {
      elements: [],
      files: {},
      appState: { viewBackgroundColor: "#ffffff" },
      ...data,
    });
  }

  async getDrawing(id: string): Promise<DrawingRecord> {
    const drawing = await this.json<DrawingRecord>("GET", `/drawings/${id}`);
    const previous = this.versions.get(id) ?? 0;
    if (drawing.version < previous) {
      throw new Error(
        `Drawing ${id} went back from version ${previous} to ${drawing.version}`,
      );
    }
    this.versions.set(id, drawing.version);
    return drawing;
  }

  async putScene(
    id: string,
    change: (elements: SceneElement[]) => SceneElement[],
  ): Promise<DrawingRecord> {
    const current = await this.getDrawing(id);
    return this.json("PUT", `/drawings/${id}`, {
      version: current.version,
      elements: change(current.elements),
    });
  }

  async createUser(
    user: Omit<SimUser, "id" | "role"> & { mustResetPassword?: boolean },
  ): Promise<SimUser> {
    const created = await this.json("POST", "/auth/users", user);
    return { ...user, id: created.user.id, role: "USER" };
  }

  async share(
    drawingId: string,
    user: SimUser,
    permission: "view" | "edit" = "edit",
  ) {
    await this.json("POST", `/drawings/${drawingId}/permissions`, {
      granteeUserId: user.id,
      permission,
    });
  }
}

export type Session = {
  context: BrowserContext;
  user: SimUser | null;
  openTab(drawingId: string): Promise<EditorTab>;
  newPage(): Promise<Page>;
};

export type OpenSession = (
  user: SimUser | null,
  options?: { baseURL?: string; context?: BrowserContextOptions },
) => Promise<Session>;

type TestFixtures = {
  guard: ErrorGuard;
  random: Random;
  openSession: OpenSession;
  openApi: (user: SimUser, baseURL?: string) => Promise<ApiClient>;
  api: ApiClient;
  newDatabase: () => string;
  startStack: (options: StackOptions) => Promise<Stack>;
};

type WorkerFixtures = { stackOptions: StackOptions; stack: Stack };

const createSession = async (
  browser: Browser,
  guard: ErrorGuard,
  baseURL: string,
  user: SimUser | null,
  options?: BrowserContextOptions,
): Promise<Session> => {
  const context = await browser.newContext({
    baseURL,
    viewport: { width: 1280, height: 800 },
    ...options,
  });
  guard.attach(context, user?.username ?? "guest");
  if (user) await new ApiClient(context.request, baseURL).signIn(user);
  return {
    context,
    user,
    newPage: () => context.newPage(),
    openTab: async (drawingId) => {
      const tab = new EditorTab(await context.newPage(), drawingId);
      await tab.open();
      return tab;
    },
  };
};

const rerunCommand = (testInfo: TestInfo, seed: number) =>
  `SIM_SEED=${seed} npm run test:simulators -- ${testInfo.titlePath[0]} -g ${JSON.stringify(testInfo.title)}`;

export const test = base.extend<TestFixtures, WorkerFixtures>({
  stackOptions: [{}, { scope: "worker", option: true }],
  stack: [
    async ({ stackOptions }, use) => {
      const stack = await launchStack(stackOptions);
      await use(stack);
      await stack.stop();
    },
    { scope: "worker", timeout: 180_000 },
  ],
  baseURL: async ({ stack }, use) => {
    await use(stack.baseURL);
  },
  random: async ({ browserName }, use, testInfo) => {
    const seed =
      Number(process.env.SIM_SEED) ||
      hash([browserName, ...testInfo.titlePath].join(" "));
    testInfo.annotations.push({ type: "seed", description: String(seed) });
    await use(createRandom(seed));
  },
  guard: [
    async ({ stack, random }, use, testInfo) => {
      const guard = new ErrorGuard();
      await use(guard);
      const problems = guard.report();
      if (problems.length > 0 || testInfo.status !== testInfo.expectedStatus) {
        console.log(
          `[simulators] seed ${random.seed}\n  ${rerunCommand(testInfo, random.seed)}`,
        );
        for (const { baseURL, backendLog } of new Set([
          stack,
          ...runningStacks,
        ])) {
          await testInfo.attach(`server ${baseURL}`, {
            body: backendLog(),
            contentType: "text/plain",
          });
        }
      }
      if (problems.length > 0) {
        throw new Error(
          `The app reported ${problems.length} unexpected error(s):\n${problems.join("\n")}`,
        );
      }
    },
    { auto: true },
  ],
  context: async ({ context, guard }, use) => {
    guard.attach(context, "default");
    await use(context);
  },
  openSession: async ({ browser, guard, stack }, use) => {
    const contexts: BrowserContext[] = [];
    await use(async (user, options) => {
      const session = await createSession(
        browser,
        guard,
        options?.baseURL ?? stack.baseURL,
        user,
        options?.context,
      );
      contexts.push(session.context);
      return session;
    });
    await Promise.all(contexts.map((context) => context.close()));
  },
  openApi: async ({ stack }, use) => {
    const contexts: APIRequestContext[] = [];
    await use(async (user, baseURL = stack.baseURL) => {
      const context = await playwrightRequest.newContext();
      contexts.push(context);
      const client = new ApiClient(context, baseURL);
      await client.signIn(user);
      return client;
    });
    await Promise.all(contexts.map((context) => context.dispose()));
  },
  newDatabase: async ({ browserName }, use) => {
    const databases: { directory: string; url: string }[] = [];
    await use(() => {
      const directory = temporaryDirectory(`database-${browserName}`);
      const url = createDatabaseUrl(directory);
      databases.push({ directory, url });
      return url;
    });
    for (const { directory, url } of databases) {
      await dropDatabase(url);
      fs.rmSync(directory, { recursive: true, force: true });
    }
  },
  startStack: async ({ newDatabase }, use) => {
    const stacks: Stack[] = [];
    await use(async (options) => {
      const stack = await launchStack({
        databaseUrl: newDatabase(),
        ...options,
      });
      stacks.push(stack);
      return stack;
    });
    await Promise.all(stacks.map((stack) => stack.stop()));
  },
  api: async ({ openApi }, use) => {
    await use(await openApi(owner));
  },
});

const describeDifference = (
  label: string,
  expected: ReturnType<typeof liveScene>,
  actual: ReturnType<typeof liveScene>,
): string[] => {
  const byId = new Map(actual.map((element) => [element.id, element]));
  const problems = expected.flatMap((element) => {
    const other = byId.get(element.id);
    byId.delete(element.id);
    if (!other) return [`${label} is missing ${element.id}`];
    return JSON.stringify(other) === JSON.stringify(element)
      ? []
      : [
          `${label} differs on ${element.id}: ${JSON.stringify(other)} instead of ${JSON.stringify(element)}`,
        ];
  });
  for (const id of byId.keys()) problems.push(`${label} has extra ${id}`);
  return problems;
};

const SETTLED_MS = 2_500;

export const expectConverged = async (
  api: ApiClient,
  session: Session,
  tabs: EditorTab[],
  timeout = 30_000,
): Promise<DrawingRecord> => {
  const { drawingId } = tabs[0];
  let settledVersion = 0;
  let settledAt = 0;
  let server: DrawingRecord | undefined;
  await expect
    .poll(
      async () => {
        server = await api.getDrawing(drawingId);
        const expected = liveScene(server.elements);
        const problems = (
          await Promise.all(
            tabs.map(async (tab, index) =>
              describeDifference(
                `tab ${index + 1}`,
                expected,
                liveScene(await tab.elements()),
              ),
            ),
          )
        ).flat();
        if (problems.length > 0 || settledVersion !== server.version) {
          settledVersion = server.version;
          settledAt = Date.now();
          return problems.length > 0 ? problems : ["still settling"];
        }
        return Date.now() - settledAt >= SETTLED_MS ? [] : ["still settling"];
      },
      { timeout, message: "server and open tabs converge" },
    )
    .toEqual([]);
  const reloaded = await session.openTab(drawingId);
  try {
    expect(
      describeDifference(
        "reloaded tab",
        liveScene(server!.elements),
        liveScene(await reloaded.elements()),
      ),
    ).toEqual([]);
  } finally {
    await reloaded.page.close();
  }
  const final = await api.getDrawing(drawingId);
  expect(final.version, "opening a tab must not save the drawing").toBe(
    server!.version,
  );
  for (const tab of tabs) expect(tab.versionProblems).toEqual([]);
  return final;
};

export const liveIds = (drawing: DrawingRecord): string[] =>
  liveScene(drawing.elements).map((element) => element.id);

export { editor, owner };
export type { SimUser, Stack };
