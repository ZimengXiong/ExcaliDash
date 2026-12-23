import { expect, type Page, type Request } from "@playwright/test";

export type SceneElement = {
  id: string;
  type: string;
  x: number;
  y: number;
  width: number;
  height: number;
  version: number;
  versionNonce: number;
  isDeleted: boolean;
  [key: string]: any;
};

export const SCENE_SAVE = /\/api\/drawings\/[^/?]+(\/scene)?$/;

export const isSceneSave = (request: Request): boolean =>
  SCENE_SAVE.test(request.url()) &&
  (request.method() === "PATCH" ||
    (request.method() === "PUT" &&
      Boolean(request.postData()?.includes('"elements"'))));

export type Shape = "rectangle" | "diamond" | "ellipse";

const round = (value: unknown) => Math.round(Number(value ?? 0) * 100) / 100;

export const liveScene = (elements: SceneElement[]) =>
  elements
    .filter((element) => !element.isDeleted)
    .map((element) => ({
      id: element.id,
      type: element.type,
      x: round(element.x),
      y: round(element.y),
      width: round(element.width),
      height: round(element.height),
      angle: round(element.angle),
      version: element.version,
      versionNonce: element.versionNonce,
      text: element.text ?? null,
      fileId: element.fileId ?? null,
    }))
    .sort((left, right) => (left.id < right.id ? -1 : 1));

export const shape = (
  id: string,
  box: { x: number; y: number; width?: number; height?: number },
  overrides: Partial<SceneElement> = {},
): SceneElement => ({
  id,
  type: "rectangle",
  width: 120,
  height: 80,
  ...box,
  angle: 0,
  strokeColor: "#1e1e1e",
  backgroundColor: "#a5d8ff",
  fillStyle: "solid",
  strokeWidth: 2,
  strokeStyle: "solid",
  roughness: 0,
  opacity: 100,
  groupIds: [],
  frameId: null,
  roundness: null,
  seed: 1,
  version: 1,
  versionNonce: 1,
  isDeleted: false,
  boundElements: null,
  updated: 1,
  link: null,
  locked: false,
  index: `a${id.length}`,
  ...overrides,
});

export class EditorTab {
  readonly versionProblems: string[] = [];
  private lastSavedVersion = 0;

  constructor(
    readonly page: Page,
    readonly drawingId: string,
  ) {
    page.on("response", async (response) => {
      if (
        response.status() !== 200 ||
        !response.url().includes(drawingId) ||
        !isSceneSave(response.request())
      )
        return;
      const saved = await response.json().catch(() => null);
      if (typeof saved?.version !== "number") return;
      if (saved.version <= this.lastSavedVersion) {
        this.versionProblems.push(
          `save moved version from ${this.lastSavedVersion} to ${saved.version}`,
        );
      }
      this.lastSavedVersion = saved.version;
    });
  }

  get canvas() {
    return this.page.locator("canvas.excalidraw__canvas.interactive");
  }

  async open() {
    const joined = this.waitForRoom();
    await this.page.goto(`/editor/${this.drawingId}`);
    await this.waitUntilReady(joined);
  }

  async waitForReload(trigger: () => Promise<void>) {
    const joined = this.waitForRoom();
    const loaded = this.page.waitForEvent("load");
    await trigger();
    await loaded;
    await this.waitUntilReady(joined);
  }

  private waitForRoom(): Promise<void> {
    return new Promise((resolve) => {
      this.page.on("websocket", (socket) => {
        socket.on("framereceived", ({ payload }) => {
          if (payload.toString().includes("presence-update")) resolve();
        });
      });
    });
  }

  private async waitUntilReady(joined: Promise<void>) {
    await expect(this.canvas).toBeVisible({ timeout: 45_000 });
    await this.page.waitForFunction(() => {
      const api = (window as any).__EXCALIDASH_EXCALIDRAW_API__;
      return Boolean(api) && api.getAppState().isLoading === false;
    });
    await joined;
  }

  elements(): Promise<SceneElement[]> {
    return this.page.evaluate(() =>
      JSON.parse(
        JSON.stringify(
          (
            window as any
          ).__EXCALIDASH_EXCALIDRAW_API__.getSceneElementsIncludingDeleted(),
        ),
      ),
    );
  }

  async reaches(ids: string[], timeout: number): Promise<boolean> {
    const expected = JSON.stringify([...ids].sort());
    return expect
      .poll(
        () =>
          this.liveIds().then(
            (live) => JSON.stringify(live),
            () => "",
          ),
        { timeout },
      )
      .toBe(expected)
      .then(
        () => true,
        () => false,
      );
  }

  async element(id: string): Promise<SceneElement | undefined> {
    return (await this.elements()).find(
      (element) => element.id === id && !element.isDeleted,
    );
  }

  async liveIds(): Promise<string[]> {
    return liveScene(await this.elements()).map((element) => element.id);
  }

  selectedIds(): Promise<string[]> {
    return this.page.evaluate(() => {
      const { selectedElementIds } = (
        window as any
      ).__EXCALIDASH_EXCALIDRAW_API__.getAppState();
      return Object.keys(selectedElementIds).filter(
        (id) => selectedElementIds[id],
      );
    });
  }

  private clientPoint(point: { x: number; y: number }) {
    return this.page.evaluate(({ x, y }) => {
      const state = (window as any).__EXCALIDASH_EXCALIDRAW_API__.getAppState();
      return {
        x: (x + state.scrollX) * state.zoom.value + state.offsetLeft,
        y: (y + state.scrollY) * state.zoom.value + state.offsetTop,
      };
    }, point);
  }

  private async expectOpenCanvas(points: { x: number; y: number }[]) {
    const covered = await this.page.evaluate(
      (candidates) =>
        candidates.filter(
          ({ x, y }) =>
            !(document.elementFromPoint(x, y) instanceof HTMLCanvasElement),
        ),
      points,
    );
    if (covered.length > 0) {
      throw new Error(`Canvas is covered at ${JSON.stringify(covered)}`);
    }
  }

  async draw(
    type: Shape,
    box: { x: number; y: number; width: number; height: number },
  ): Promise<string> {
    const from = await this.clientPoint(box);
    const to = await this.clientPoint({
      x: box.x + box.width,
      y: box.y + box.height,
    });
    const before = new Set((await this.elements()).map(({ id }) => id));
    const tool = this.page.getByTestId(`toolbar-${type}`);
    await this.page.locator("label").filter({ has: tool }).click();
    await expect(tool).toBeChecked();
    await this.expectOpenCanvas([from, to]);
    await this.page.mouse.move(from.x, from.y);
    await this.page.mouse.down();
    await this.page.mouse.move(to.x, to.y, { steps: 6 });
    await this.page.mouse.up();
    let drawn: string | undefined;
    await expect
      .poll(async () => {
        const selected = await this.selectedIds();
        drawn = selected.length === 1 ? selected[0] : undefined;
        return drawn !== undefined && !before.has(drawn);
      })
      .toBe(true);
    return drawn!;
  }

  async select(id: string) {
    const element = await this.element(id);
    if (!element) throw new Error(`Cannot select missing element ${id}`);
    const edge = await this.clientPoint({
      x: element.x + element.width / 2,
      y: element.y,
    });
    await this.page.mouse.move(edge.x, edge.y);
    await this.page.keyboard.press("Escape");
    await this.expectOpenCanvas([edge]);
    await this.page.mouse.click(edge.x, edge.y);
    await expect.poll(() => this.selectedIds()).toEqual([id]);
  }

  async nudge(id: string, key: "ArrowRight" | "ArrowDown", times: number) {
    await this.select(id);
    const before = (await this.element(id))!;
    for (let step = 0; step < times; step += 1) {
      await this.page.keyboard.press(key);
    }
    await expect
      .poll(async () => {
        const after = await this.element(id);
        return after && after.x + after.y > before.x + before.y;
      })
      .toBe(true);
  }

  async dragFilled(id: string, dx: number, dy: number) {
    const element = await this.element(id);
    if (!element) throw new Error(`Cannot drag missing element ${id}`);
    const center = {
      x: element.x + element.width / 2,
      y: element.y + element.height / 2,
    };
    const from = await this.clientPoint(center);
    const to = await this.clientPoint({ x: center.x + dx, y: center.y + dy });
    await this.page.mouse.move(from.x, from.y);
    await this.page.keyboard.press("Escape");
    await this.page.mouse.down();
    await this.page.mouse.move(to.x, to.y, { steps: 8 });
    await this.page.mouse.up();
    await expect
      .poll(async () => {
        const moved = await this.element(id);
        return moved && Math.abs(moved.x - element.x - dx) < 1.5;
      })
      .toBe(true);
  }

  async zoomToFit() {
    await this.page.locator(".excalidraw-container").first().focus();
    await this.page.keyboard.press("Shift+Digit1");
  }

  async remove(id: string) {
    await this.select(id);
    await this.page.keyboard.press("Delete");
    await expect.poll(() => this.element(id)).toBeUndefined();
  }
}
