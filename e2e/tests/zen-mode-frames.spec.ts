import { test, expect, type Page } from "@playwright/test";
import { createDrawing, deleteDrawing, getDrawing } from "./helpers/api";

/** Zen mode hides frame outlines and names, for presenting on a screen share. */

const base = {
  angle: 0,
  strokeColor: "#ff0000",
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
};

const elements = [
  // Sticks out of the frame on the right: clipped at its edge.
  {
    ...base,
    id: "red",
    type: "rectangle",
    x: 300,
    y: 100,
    width: 200,
    height: 100,
    frameId: "frame",
  },
  {
    ...base,
    id: "frame",
    type: "frame",
    name: "Agenda",
    x: 0,
    y: 0,
    width: 400,
    height: 300,
  },
];

/** Drawn pixels on the scene canvas: the red box, and anything else. */
const drawnPixels = (page: Page) =>
  page.evaluate(() => {
    const canvas = document.querySelector<HTMLCanvasElement>(
      "canvas.excalidraw__canvas.static",
    )!;
    const { data } = canvas
      .getContext("2d")!
      .getImageData(0, 0, canvas.width, canvas.height);
    let red = 0;
    let other = 0;
    for (let i = 0; i < data.length; i += 4) {
      const [r, g, b] = [data[i], data[i + 1], data[i + 2]];
      if (r === 255 && g === b) {
        if (g < 255) red += 1;
      } else {
        other += 1;
      }
    }
    return { red, other };
  });

test.describe("Zen mode", () => {
  let drawingId = "";

  test.afterEach(async ({ request }) => {
    if (drawingId) await deleteDrawing(request, drawingId);
  });

  test("hides frame outlines and names, and keeps clipping", async ({
    page,
    request,
  }) => {
    const drawing = await createDrawing(request, {
      name: `Zen_Frames_${Date.now()}`,
      elements,
    });
    drawingId = drawing.id;
    await page.goto(`/editor/${drawing.id}`);
    const name = page.locator(".excalidraw").getByText("Agenda");
    await expect(name).toBeVisible();
    // Shortcuts need the editor focused; this spot is empty canvas.
    await page
      .locator("canvas.excalidraw__canvas.interactive")
      .click({ position: { x: 200, y: 300 } });
    await expect
      .poll(async () => (await drawnPixels(page)).other)
      .toBeGreaterThan(0);
    const before = await drawnPixels(page);
    expect(before.red).toBeGreaterThan(0);

    await page.keyboard.press("Alt+KeyZ");
    await expect(name).toBeHidden();
    await expect.poll(async () => (await drawnPixels(page)).other).toBe(0);
    // Unclipped, the box would be twice as wide.
    const { red } = await drawnPixels(page);
    expect(red / before.red).toBeGreaterThan(0.9);
    expect(red / before.red).toBeLessThan(1.1);

    // The dashboard thumbnail is shared, so it keeps the frame's name.
    await page.keyboard.press("ControlOrMeta+KeyS");
    await expect
      .poll(async () => (await getDrawing(request, drawing.id)).preview)
      .toContain("<svg");
    expect((await getDrawing(request, drawing.id)).preview).toContain("Agenda");

    await page.keyboard.press("Alt+KeyZ");
    await expect(name).toBeVisible();
    await expect.poll(() => drawnPixels(page)).toEqual(before);
  });
});
