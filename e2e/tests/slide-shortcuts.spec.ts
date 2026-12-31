import { test, expect, type Page } from "@playwright/test";
import { createDrawing, deleteDrawing } from "./helpers/api";

/** Alt+Left / Alt+Right move the canvas between slides, animated. */

const element = (id: string, type: string, box: number[], extra: object) => ({
  id,
  type,
  x: box[0],
  y: box[1],
  width: box[2],
  height: box[3],
  angle: 0,
  strokeColor: "#1e1e1e",
  backgroundColor: "#ff0000",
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
  ...extra,
});

const frame = (id: string, box: number[], slide: object) =>
  element(id, "frame", box, { name: id, customData: { slide } });

const elements = [
  element("box", "rectangle", [300, 150, 200, 150], {
    frameId: "one",
    boundElements: [{ id: "arrow", type: "arrow" }],
  }),
  // A straight arrow to nowhere; Excalidraw does not follow those.
  element("arrow", "arrow", [500, 220, 100, 0], {
    frameId: "one",
    points: [
      [0, 0],
      [100, 0],
    ],
    lastCommittedPoint: null,
    startBinding: { elementId: "box", focus: 0, gap: 1 },
    endBinding: null,
    startArrowhead: null,
    endArrowhead: "arrow",
    elbowed: false,
  }),
  element("dot", "rectangle", [100, 150, 100, 150], { frameId: "one" }),
  frame("one", [0, 0, 800, 450], { order: 0 }),
  frame("skipped", [0, 1000, 800, 450], { order: 1, hidden: true }),
  // Four times smaller, so jumping there zooms in.
  frame("two", [2000, 0, 200, 112], { order: 2 }),
];

type View = { zoom: number; x: number; y: number };

/** Zoom, and the scene point in the middle of the canvas. */
const view = (page: Page): Promise<View> =>
  page.evaluate(() => {
    const state = (window as any).__EXCALIDASH_EXCALIDRAW_API__.getAppState();
    const zoom = state.zoom.value;
    return {
      zoom,
      x: state.width / 2 / zoom - state.scrollX,
      y: state.height / 2 / zoom - state.scrollY,
    };
  });

const isIn = ({ x, y }: View, [left, top, width, height]: number[]) =>
  x > left && x < left + width && y > top && y < top + height;

/** Presses a key and records the zoom on every animation frame for a second. */
const zoomsWhilePressing = async (page: Page, key: string) => {
  const recording = page.evaluate(
    () =>
      new Promise<number[]>((resolve) => {
        const zooms: number[] = [];
        const start = performance.now();
        const record = () => {
          zooms.push(
            (window as any).__EXCALIDASH_EXCALIDRAW_API__.getAppState().zoom
              .value,
          );
          if (performance.now() - start < 1200) requestAnimationFrame(record);
          else resolve(zooms);
        };
        record();
      }),
  );
  await page.keyboard.press(key);
  return recording;
};

const select = (page: Page, id: string) =>
  page.evaluate(
    (id) =>
      (window as any).__EXCALIDASH_EXCALIDRAW_API__.updateScene({
        appState: { selectedElementIds: { [id]: true } },
      }),
    id,
  );

test.describe("Slide shortcuts", () => {
  let drawingId = "";

  test.beforeEach(async ({ page, request }) => {
    const drawing = await createDrawing(request, {
      name: `Slide_Shortcuts_${Date.now()}`,
      elements,
    });
    drawingId = drawing.id;
    await page.goto(`/editor/${drawing.id}`);
    await expect(
      page.locator(".excalidraw").getByText("one", { exact: true }),
    ).toBeVisible();
  });

  test.afterEach(async ({ request }) => {
    await deleteDrawing(request, drawingId);
  });

  test("move between slides with an animated pan and zoom", async ({
    page,
  }) => {
    const inOne = async () => isIn(await view(page), [0, 0, 800, 450]);
    const inTwo = async () => isIn(await view(page), [2000, 0, 200, 112]);

    await page.keyboard.press("Alt+ArrowRight");
    await page.waitForTimeout(800);
    expect(await inOne()).toBe(true);
    const zoomOnOne = (await view(page)).zoom;

    const zooms = await zoomsWhilePressing(page, "Alt+ArrowRight");
    expect(await inTwo()).toBe(true);
    const zoomOnTwo = (await view(page)).zoom;
    expect(zoomOnTwo).toBeGreaterThan(zoomOnOne * 2);
    const between = zooms.filter(
      (zoom) => zoom > zoomOnOne * 1.05 && zoom < zoomOnTwo * 0.95,
    );
    expect(new Set(between).size).toBeGreaterThan(5);

    // Stays on the last slide; the panel follows along when opened.
    await page.keyboard.press("Alt+ArrowRight");
    await page.waitForTimeout(800);
    expect(await inTwo()).toBe(true);
    await page.getByTitle("Slides", { exact: true }).click();
    const active = page.locator("[data-testid=slides-item][aria-current]");
    await expect(active).toContainText("two");
    await expect(
      page.getByText(/^(Alt|Option)\+← \/ \1\+→ to move between slides$/),
    ).toBeVisible();
    await page.keyboard.press("Alt+ArrowLeft");
    await expect(active).toContainText("one");
    await expect.poll(inOne).toBe(true);
  });

  test("do not move a selected element, unlike Shift+arrow", async ({
    page,
  }) => {
    const boxX = () =>
      page.evaluate(
        () =>
          (window as any).__EXCALIDASH_EXCALIDRAW_API__
            .getSceneElements()
            .find(({ id }: { id: string }) => id === "box").x,
      );
    await page.keyboard.press("Alt+ArrowRight");
    await page.waitForTimeout(800);
    const { width, height } = page.viewportSize()!;
    await page.mouse.click(width / 2, height / 2 + 32);
    await select(page, "box");
    await page.keyboard.press("Shift+ArrowRight");
    await expect.poll(boxX).not.toBe(300);
    const moved = await boxX();

    await page.keyboard.press("Alt+ArrowRight");
    await expect
      .poll(async () => isIn(await view(page), [2000, 0, 200, 112]))
      .toBe(true);
    expect(await boxX()).toBe(moved);
  });

  test("leave following elbow arrows to Excalidraw", async ({ page }) => {
    // Excalidraw handles keys once the canvas has been clicked.
    const { width, height } = page.viewportSize()!;
    await page.mouse.click(width / 2, height - 150);
    await page.evaluate(() => {
      const api = (window as any).__EXCALIDASH_EXCALIDRAW_API__;
      const changes: Record<string, object> = {
        arrow: {
          elbowed: true,
          fixedSegments: null,
          startBinding: { elementId: "box", fixedPoint: [1, 0.5] },
          endBinding: { elementId: "dot", fixedPoint: [0, 0.5] },
        },
        dot: { x: 600, boundElements: [{ id: "arrow", type: "arrow" }] },
      };
      api.updateScene({
        elements: api
          .getSceneElements()
          .map((element: any) => ({ ...element, ...changes[element.id] })),
        appState: { selectedElementIds: { box: true } },
      });
    });
    const before = await view(page);
    await page.keyboard.press("Alt+ArrowRight");
    await expect
      .poll(() =>
        page.evaluate(() =>
          Object.keys(
            (window as any).__EXCALIDASH_EXCALIDRAW_API__.getAppState()
              .selectedElementIds,
          ),
        ),
      )
      .toEqual(["dot"]);
    expect(await view(page)).toEqual(before);
  });

  test("work after clicking a button in the header", async ({ page }) => {
    await page.getByRole("button", { name: /header auto-hide/i }).click();
    await page.keyboard.press("Alt+ArrowRight");
    await expect
      .poll(async () => isIn(await view(page), [0, 0, 800, 450]))
      .toBe(true);
    await page.keyboard.press("Alt+ArrowRight");
    await expect
      .poll(async () => isIn(await view(page), [2000, 0, 200, 112]))
      .toBe(true);
  });

  test("continue from the slide something was last selected on", async ({
    page,
  }) => {
    await page.getByTitle("Slides", { exact: true }).click();
    const active = page.locator("[data-testid=slides-item][aria-current]");
    await select(page, "dot");
    await page.keyboard.press("Alt+ArrowRight");
    await expect(active).toContainText("two");
    // Another shape on the same slide as the one that was still selected.
    await select(page, "box");
    await expect(active).toContainText("one");
  });

  test("stop following a collaborator", async ({ page, browser, baseURL }) => {
    const other = await browser.newContext({ baseURL });
    try {
      const leader = await other.newPage();
      await leader.goto(`/editor/${drawingId}`);
      const follow = page.getByRole("button", { name: /^Follow / });
      await follow.click();
      await expect(page.locator(".follow-mode")).toBeVisible();
      await page.keyboard.press("Alt+ArrowRight");
      await expect(page.locator(".follow-mode")).toBeHidden();
      await expect(follow).toHaveAttribute("aria-pressed", "false");
    } finally {
      await other.close();
    }
  });
});
