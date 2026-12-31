import { test, expect, type Page } from "@playwright/test";
import { createDrawing, deleteDrawing } from "./helpers/api";

/**
 * Frames inside frames (an overview slide, then slides zooming into parts of
 * it). An element belongs to one frame at most, so whichever frame owns it,
 * the other one must still show it.
 */

const RED = "#ff0000"; // owned by the inner frame it is in
const BLUE = "#0000ff"; // owned by the overview, inner frame drawn over it
const GREEN = "#00ff00"; // owned by a separate frame, must never leak

const element = (id: string, type: string, box: number[], extra: object) => ({
  id,
  type,
  x: box[0],
  y: box[1],
  width: box[2],
  height: box[3],
  angle: 0,
  strokeColor: "#1e1e1e",
  backgroundColor: "transparent",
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

const frame = (id: string, box: number[], order: number) =>
  element(id, "frame", box, { name: id, customData: { slide: { order } } });

const box = (id: string, at: number[], color: string, frameId: string) =>
  element(id, "rectangle", at, { backgroundColor: color, frameId });

const elements = [
  box("red", [200, 300, 300, 200], RED, "detail-red"),
  frame("detail-red", [100, 200, 640, 360], 1),
  box("blue", [1000, 300, 300, 200], BLUE, "overview"),
  frame("detail-blue", [900, 200, 640, 360], 2),
  frame("overview", [0, 0, 1600, 900], 0),
  // Beside the overview, overlapping its edge a little: not nested.
  box("green", [1590, 300, 300, 200], GREEN, "beside"),
  frame("beside", [1580, 0, 1600, 900], 3),
];

const SLIDES = [
  { name: "overview", colors: [RED, BLUE] },
  { name: "detail-red", colors: [RED] },
  { name: "detail-blue", colors: [BLUE] },
  { name: "beside", colors: [GREEN] },
];

/** Which of the test colours fill a noticeable part of an image. */
const colorsIn = (page: Page, dataUrl: string) =>
  page.evaluate(
    async ({ dataUrl, colors }) => {
      const image = new Image();
      image.src = dataUrl;
      await image.decode();
      const canvas = document.createElement("canvas");
      canvas.width = image.width;
      canvas.height = image.height;
      const context = canvas.getContext("2d")!;
      context.drawImage(image, 0, 0);
      const { data } = context.getImageData(0, 0, image.width, image.height);
      const counts = new Map<string, number>();
      for (let i = 0; i < data.length; i += 4) {
        const hex = `#${[data[i], data[i + 1], data[i + 2]]
          .map((value) => value.toString(16).padStart(2, "0"))
          .join("")}`;
        counts.set(hex, (counts.get(hex) ?? 0) + 1);
      }
      return colors.filter((color) => (counts.get(color) ?? 0) > 1000);
    },
    { dataUrl, colors: [RED, BLUE, GREEN] },
  );

test.describe("Slides with nested frames", () => {
  let drawingId = "";

  test.beforeEach(async ({ page, request }) => {
    const drawing = await createDrawing(request, {
      name: `Nested_Frames_${Date.now()}`,
      elements,
    });
    drawingId = drawing.id;
    // Keep every page image the export draws (canvas -> PNG -> PDF).
    await page.addInitScript(() => {
      const pages: string[] = [];
      Object.assign(window, { deckPages: pages });
      const original = HTMLCanvasElement.prototype.toDataURL;
      HTMLCanvasElement.prototype.toDataURL = function (...args) {
        const url = original.apply(this, args);
        if (this.width === 1920 && this.height === 1080) pages.push(url);
        return url;
      };
    });
    await page.goto(`/editor/${drawing.id}`);
    await page.getByTitle("Slides", { exact: true }).click();
    await expect(page.getByTestId("slides-item")).toHaveCount(SLIDES.length);
  });

  test.afterEach(async ({ request }) => {
    await deleteDrawing(request, drawingId);
  });

  test("presents the content of nested frames", async ({ page }) => {
    await page.getByRole("button", { name: "Present", exact: true }).click();
    for (const { name, colors } of SLIDES) {
      const slide = page
        .getByTestId("slides-presenter")
        .getByRole("img", { name, exact: true });
      await expect(slide.locator("svg")).toBeVisible();
      // Polled: entering full screen can remount the slide while it is drawn.
      await expect
        .soft(async () => {
          const screenshot = await page.screenshot();
          const url = `data:image/png;base64,${screenshot.toString("base64")}`;
          expect(await colorsIn(page, url), name).toEqual(colors);
        })
        .toPass({ timeout: 5000 });
      await page.keyboard.press("ArrowRight");
    }
  });

  test("exports the content of nested frames to PDF", async ({ page }) => {
    const download = page.waitForEvent("download");
    await page.getByRole("button", { name: "Export", exact: true }).click();
    await page.getByRole("menuitem", { name: "Export PDF" }).click();
    await download;
    const pages = await page.evaluate(
      () => (window as unknown as { deckPages: string[] }).deckPages,
    );
    const exported: { name: string; colors: string[] }[] = [];
    for (const [index, image] of pages.entries()) {
      exported.push({
        name: SLIDES[index]?.name ?? `extra ${index}`,
        colors: await colorsIn(page, image),
      });
    }
    expect(exported).toEqual(SLIDES);
  });

  /** Clicks Duplicate on a slide card; returns the elements that were added. */
  const duplicate = async (page: Page, slide: number) => {
    const scene = () =>
      page.evaluate(() =>
        (window as any).__EXCALIDASH_EXCALIDRAW_API__
          .getSceneElements()
          .map(({ id, type, name, frameId, backgroundColor }: any) => ({
            id,
            frameId,
            label: type === "frame" ? name : backgroundColor,
          })),
      );
    const before = new Set((await scene()).map(({ id }: any) => id));
    const card = page.getByTestId("slides-item").nth(slide);
    await card.hover();
    await card.getByTitle("Duplicate").click();
    await expect.poll(async () => (await scene()).length).not.toBe(before.size);
    const added = (await scene()).filter(({ id }: any) => !before.has(id));
    // Name the owning frame instead of its random id.
    return Object.fromEntries(
      added.map(({ label, frameId }: any) => [
        label,
        frameId && added.find(({ id }: any) => id === frameId)?.label,
      ]),
    );
  };

  test("duplicates an overview with its nested frames and their content", async ({
    page,
  }) => {
    expect(await duplicate(page, 0)).toEqual({
      overview: null,
      "detail-red": null,
      "detail-blue": null,
      [RED]: "detail-red",
      [BLUE]: "overview",
    });
  });

  test("duplicates a nested frame without the frame around it", async ({
    page,
  }) => {
    expect(await duplicate(page, 2)).toEqual({
      "detail-blue": null,
      [BLUE]: "detail-blue",
    });
  });
});
