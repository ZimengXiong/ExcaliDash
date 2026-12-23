import type { BrowserContext, CDPSession, Page } from "@playwright/test";
import {
  editor,
  expect,
  expectConverged,
  liveIds,
  owner,
  test,
  type ApiClient,
  type ErrorGuard,
  type OpenSession,
  type Random,
} from "./harness";
import { liveScene, shape, type EditorTab, type Shape } from "./editor";

const DRAWING_SAVE = /\/api\/drawings\/[^/?]+$/;
const BYTES_PER_SECOND = 1_500_000 / 8;
const ROUND_TRIP_MS = 200;
const SHAPES: Shape[] = ["rectangle", "diamond", "ellipse"];

type Network = { setOffline(offline: boolean): Promise<void> };

const slowNetwork = async (page: Page, guard: ErrorGuard): Promise<Network> => {
  const context: BrowserContext = page.context();
  const session: CDPSession = await context.newCDPSession(page);
  await session.send("Network.enable");
  const setOffline = async (offline: boolean) => {
    if (offline) guard.setOffline(context, true);
    await session.send("Network.emulateNetworkConditions", {
      offline,
      latency: ROUND_TRIP_MS,
      downloadThroughput: BYTES_PER_SECOND,
      uploadThroughput: BYTES_PER_SECOND,
    });
  };
  await setOffline(false);
  return { setOffline };
};

class SeededEditor {
  readonly live = new Set<string>();
  readonly removed = new Set<string>();
  private cell = 0;

  constructor(
    readonly name: string,
    readonly tab: EditorTab,
    private readonly random: Random,
    private readonly column: number,
  ) {}

  private nextBox() {
    const index = this.cell;
    this.cell += 1;
    return {
      x: this.column + (index % 3) * 110 + this.random.int(0, 12),
      y: 90 + Math.floor(index / 3) * 90 + this.random.int(0, 10),
      width: this.random.int(50, 75),
      height: this.random.int(35, 55),
    };
  }

  async draw() {
    const id = await this.tab.draw(this.random.pick(SHAPES), this.nextBox());
    this.live.add(id);
    return id;
  }

  async act() {
    const own = [...this.live];
    const roll = this.random.next();
    if (own.length < 3 || (roll < 0.5 && this.cell < 15)) {
      await this.draw();
    } else if (roll < 0.8) {
      await this.tab.nudge(
        this.random.pick(own),
        this.random.pick(["ArrowRight", "ArrowDown"] as const),
        this.random.int(1, 4),
      );
    } else {
      const id = this.random.pick(own);
      await this.tab.remove(id);
      this.live.delete(id);
      this.removed.add(id);
    }
  }
}

const expectSaved = async (
  api: ApiClient,
  drawingId: string,
  editors: SeededEditor[],
) => {
  await expect
    .poll(
      async () => {
        const saved = new Map(
          liveScene((await api.getDrawing(drawingId)).elements).map(
            (element) => [element.id, JSON.stringify(element)],
          ),
        );
        const unsaved = await Promise.all(
          editors.map(async ({ name, live, tab }) =>
            liveScene(await tab.elements())
              .filter(
                (element) =>
                  live.has(element.id) &&
                  saved.get(element.id) !== JSON.stringify(element),
              )
              .map(
                (element) =>
                  `${name}'s ${element.type} ${element.id} v${element.version}, server has ${saved.get(element.id) ?? "nothing"}`,
              ),
          ),
        );
        return unsaved.flat();
      },
      { timeout: 45_000, message: "every edit reaches the server" },
    )
    .toEqual([]);
};

const expectIdle = async (tabs: EditorTab[]) => {
  let last = "";
  let since = 0;
  await expect
    .poll(
      async () => {
        const scenes = await Promise.all(tabs.map((tab) => tab.elements()));
        const current = JSON.stringify(
          scenes.map((elements) =>
            elements.map(({ id, version }) => [id, version]),
          ),
        );
        if (current !== last) {
          last = current;
          since = Date.now();
        }
        return Date.now() - since;
      },
      {
        timeout: 20_000,
        message: "elements stop changing once nobody is editing",
      },
    )
    .toBeGreaterThan(1_500);
};

const openEditors = async ({
  api,
  guard,
  openSession,
  random,
}: {
  api: ApiClient;
  guard: ErrorGuard;
  openSession: OpenSession;
  random: Random;
}) => {
  guard.allow(409, DRAWING_SAVE);
  const drawing = await api.createDrawing({
    name: "S2 slow collaboration",
    elements: [
      shape(
        "corner",
        { x: 300, y: 60, width: 60, height: 20 },
        { index: "a0" },
      ),
      shape(
        "contested",
        { x: 640, y: 560, width: 80, height: 60 },
        { index: "a1" },
      ),
    ],
  });
  await api.share(drawing.id, editor);
  const session = await openSession(owner);
  const otherSession = await openSession(editor);
  const tabs = [
    await session.openTab(drawing.id),
    await otherSession.openTab(drawing.id),
  ];
  await slowNetwork(tabs[0].page, guard);
  const otherNetwork = await slowNetwork(tabs[1].page, guard);
  const first = new SeededEditor("owner", tabs[0], random, 300);
  const second = new SeededEditor("editor", tabs[1], random, 700);
  const expectEverythingSaved = async () => {
    await expectIdle(tabs);
    await expectSaved(api, drawing.id, [first, second]);
    const settled = await expectConverged(api, session, tabs);
    expect(liveIds(settled)).toEqual(
      ["contested", "corner", ...first.live, ...second.live].sort(),
    );
  };
  return {
    drawing,
    first,
    second,

    otherNetwork,
    otherSession,
    expectEverythingSaved,
  };
};

test("two people drawing at the same moment do not keep rewriting each other's shapes", async ({
  api,
  guard,
  openSession,
  random,
}) => {
  const { first, second, expectEverythingSaved } = await openEditors({
    api,
    guard,
    openSession,
    random,
  });
  for (let round = 0; round < 6; round += 1) {
    await Promise.all([first.draw(), second.draw()]);
    await expectIdle([first.tab, second.tab]);
  }
  await expectEverythingSaved();
});

test("two people drawing, moving and deleting at the same time on a slow connection lose nothing", async ({
  api,
  guard,
  openSession,
  random,
}) => {
  test.setTimeout(240_000);
  const { first, second, expectEverythingSaved } = await openEditors({
    api,
    guard,
    openSession,
    random,
  });
  for (let round = 0; round < 10; round += 1) {
    await Promise.all([first.act(), second.act()]);
  }
  await Promise.all([
    first.tab.nudge("contested", "ArrowRight", 3),
    second.tab.nudge("contested", "ArrowDown", 3),
  ]);
  await expectEverythingSaved();
});

test("edits made while offline are saved after reconnecting", async ({
  api,
  guard,
  openSession,
  random,
}) => {
  test.setTimeout(240_000);
  const {
    drawing,
    first,
    second,
    otherNetwork,
    otherSession,
    expectEverythingSaved,
  } = await openEditors({ api, guard, openSession, random });
  await first.draw();
  await expectEverythingSaved();
  await second.draw();
  await expectEverythingSaved();

  await otherNetwork.setOffline(true);
  const madeOffline = await second.draw();
  await second.tab.nudge(madeOffline, "ArrowDown", 2);
  const madeOnline = await first.draw();
  await expect
    .poll(async () => liveIds(await api.getDrawing(drawing.id)))
    .toContain(madeOnline);
  expect(await second.tab.liveIds()).not.toContain(madeOnline);

  await otherNetwork.setOffline(false);
  await expect
    .poll(() => second.tab.liveIds(), {
      timeout: 45_000,
      message: "the reconnected tab catches up",
    })
    .toContain(madeOnline);
  guard.setOffline(otherSession.context, false);
  await expectEverythingSaved();
});

const sceneOfAtLeast = (bytes: number) => {
  const elements = [];
  let size = 0;
  for (let index = 0; size < bytes; index += 1) {
    const element = shape(
      `bulk-${String(index).padStart(4, "0")}`,
      {
        x: 700 + (index % 40) * 12,
        y: 100 + Math.floor(index / 40) * 12,
        width: 8,
        height: 8,
      },
      { index: `b${String(index).padStart(3, "0")}V` },
    );
    elements.push(element);
    size += JSON.stringify(element).length;
  }
  return elements;
};

for (const { label, bytes } of [
  { label: "8 KB", bytes: 8 * 1024 },
  { label: "96 KB", bytes: 96 * 1024 },
]) {
  test(`edits to a ${label} drawing survive closing and reopening the tab on a slow connection`, async ({
    api,
    guard,
    openSession,
  }) => {
    guard.allow(409, DRAWING_SAVE);
    const drawing = await api.createDrawing({
      name: `S2 close ${label}`,
      elements: sceneOfAtLeast(bytes),
    });
    const session = await openSession(owner);
    const tab = await session.openTab(drawing.id);
    await slowNetwork(tab.page, guard);
    const acknowledged = await tab.draw("rectangle", {
      x: 540,
      y: 110,
      width: 100,
      height: 70,
    });
    await expect
      .poll(async () => liveIds(await api.getDrawing(drawing.id)), {
        timeout: 30_000,
      })
      .toContain(acknowledged);
    const lastEdit = await tab.draw("ellipse", {
      x: 540,
      y: 220,
      width: 100,
      height: 70,
    });

    let askedToStay = false;
    tab.page.on("dialog", async (dialog) => {
      askedToStay = true;
      await dialog.dismiss();
    });
    await tab.page.close({ runBeforeUnload: true });
    await expect.poll(() => tab.page.isClosed() || askedToStay).toBe(true);
    if (askedToStay) {
      await expect
        .poll(async () => liveIds(await api.getDrawing(drawing.id)), {
          timeout: 30_000,
        })
        .toContain(lastEdit);
      await tab.page.close();
    }

    const reopened = await session.openTab(drawing.id);
    const final = await expectConverged(api, session, [reopened]);
    expect.soft(liveIds(final), "acknowledged edit").toContain(acknowledged);
    expect
      .soft(liveIds(final), "edit made right before closing")
      .toContain(lastEdit);
    expect(liveIds(final)).toHaveLength(drawing.elements.length + 2);
  });
}
