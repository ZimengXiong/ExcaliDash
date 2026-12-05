import {
  test,
  expect,
  type APIRequestContext,
  type Page,
} from "@playwright/test";
import {
  API_URL,
  createDrawing,
  deleteDrawing,
  getCsrfHeaders,
  getDrawing,
} from "./helpers/api";

// The suite shares one user, so the personal default is reset after each test.
const savePreferences = async (
  request: APIRequestContext,
  data: Record<string, unknown>,
) => {
  const response = await request.put(`${API_URL}/auth/preferences`, {
    headers: {
      "Content-Type": "application/json",
      ...(await getCsrfHeaders(request)),
    },
    data,
  });
  expect(response.ok()).toBe(true);
};

const readPreferences = async (request: APIRequestContext) => {
  const response = await request.get(`${API_URL}/auth/preferences`);
  expect(response.ok()).toBe(true);
  return (await response.json()).preferences ?? {};
};

async function openEditor(page: Page, id: string) {
  await page.goto(`/editor/${id}`);
  await expect(
    page.locator("canvas.excalidraw__canvas.interactive"),
  ).toBeVisible();
  await page.waitForFunction(() =>
    Boolean((window as any).__EXCALIDASH_EXCALIDRAW_API__),
  );
}

// Draws through the real toolbar and pointer, then reads back the new shape.
async function drawRectangle(page: Page, offset = 0) {
  const box = await page
    .locator("canvas.excalidraw__canvas.interactive")
    .boundingBox();
  if (!box) throw new Error("Canvas not found");
  await page.locator('label:has([data-testid="toolbar-rectangle"])').click();
  await page.mouse.move(box.x + 300 + offset, box.y + 200);
  await page.mouse.down();
  await page.mouse.move(box.x + 450 + offset, box.y + 300, { steps: 5 });
  await page.mouse.up();
  return page.evaluate(() => {
    const elements = (window as any).__EXCALIDASH_EXCALIDRAW_API__
      .getSceneElements()
      .filter((element: any) => element.type === "rectangle");
    const { roughness, strokeColor, strokeStyle } = elements.at(-1) ?? {};
    return { count: elements.length, roughness, strokeColor, strokeStyle };
  });
}

test.describe("Default style for new shapes", () => {
  const createdDrawingIds: string[] = [];

  test.afterEach(async ({ request }) => {
    await savePreferences(request, { defaultElementStyle: null });
    for (const id of createdDrawingIds.splice(0)) {
      await deleteDrawing(request, id).catch(() => undefined);
    }
  });

  test("new shapes use the personal default, and a board default overrides it", async ({
    page,
    request,
  }) => {
    await page.goto("/settings");
    const settings = page.getByTestId("default-element-style");
    await settings
      .getByRole("group", { name: "Sloppiness" })
      .getByRole("button", { name: "Architect" })
      .click();
    await settings.getByRole("button", { name: "Stroke #1971c2" }).click();
    await settings
      .getByRole("group", { name: "Stroke style" })
      .getByRole("button", { name: "Dashed" })
      .click();
    await expect
      .poll(async () => (await readPreferences(request)).defaultElementStyle)
      .toEqual({ roughness: 0, strokeColor: "#1971c2", strokeStyle: "dashed" });

    const drawing = await createDrawing(request, {
      name: `DefaultStyle_${Date.now()}`,
    });
    createdDrawingIds.push(drawing.id);
    await openEditor(page, drawing.id);
    expect(await drawRectangle(page)).toEqual({
      count: 1,
      roughness: 0,
      strokeColor: "#1971c2",
      strokeStyle: "dashed",
    });

    // Pick "Cartoonist" in Excalidraw's own panel, then save it for the board.
    await page.locator('label[title="Cartoonist"]').click();
    await page.getByTestId("main-menu-trigger").click();
    await page.getByText("Set current style as board default").click();
    await expect
      .poll(
        async () =>
          (await getDrawing(request, drawing.id)).appState?.defaultElementStyle
            ?.roughness,
      )
      .toBe(2);

    // Reopening uses the board default over the personal one, as a whole.
    await openEditor(page, drawing.id);
    expect(await drawRectangle(page, 200)).toEqual({
      count: 2,
      roughness: 2,
      strokeColor: "#1971c2",
      strokeStyle: "dashed",
    });

    // Clearing it brings the personal default back on the next open.
    await page.getByTestId("main-menu-trigger").click();
    await page.getByText("Clear board default").click();
    await expect
      .poll(
        async () =>
          (await getDrawing(request, drawing.id)).appState?.defaultElementStyle,
      )
      .toBeUndefined();
    await openEditor(page, drawing.id);
    expect(await drawRectangle(page, 400)).toMatchObject({
      count: 3,
      roughness: 0,
    });
  });
  test("a custom color is saved once picked, and reset clears the default", async ({
    page,
    request,
  }) => {
    await page.goto("/settings");
    const settings = page.getByTestId("default-element-style");
    const customStroke = settings.getByLabel("Custom stroke");
    const strokeInput = await customStroke.elementHandle();
    await customStroke.fill("#123456");
    await expect
      .poll(async () => (await readPreferences(request)).defaultElementStyle)
      .toEqual({ strokeColor: "#123456" });
    // A second pick lands on the same input: remounting it would close a
    // modeless OS color panel after the first change.
    await customStroke.fill("#654321");
    await expect
      .poll(async () => (await readPreferences(request)).defaultElementStyle)
      .toEqual({ strokeColor: "#654321" });
    expect(await strokeInput!.evaluate((input) => input.isConnected)).toBe(
      true,
    );
    // Background starts transparent; black must still register as a change.
    await settings.getByLabel("Custom background").fill("#000000");
    await expect
      .poll(async () => (await readPreferences(request)).defaultElementStyle)
      .toEqual({ strokeColor: "#654321", backgroundColor: "#000000" });

    await settings
      .getByRole("button", { name: "Reset to app default" })
      .click();
    await expect
      .poll(
        async () =>
          (await readPreferences(request)).defaultElementStyle ?? "cleared",
      )
      .toBe("cleared");
  });

  test("a personal default that loads after the board opened still applies", async ({
    page,
    request,
  }) => {
    await savePreferences(request, {
      defaultElementStyle: { roughness: 0, strokeColor: "#2f9e44" },
    });
    const drawing = await createDrawing(request, {
      name: `DefaultStyleLate_${Date.now()}`,
    });
    createdDrawingIds.push(drawing.id);

    // Hold the preferences read until the editor is up, as on a browser that
    // has never stored them locally.
    let release!: () => void;
    const released = new Promise<void>((resolve) => {
      release = resolve;
    });
    await page.route("**/auth/preferences", async (route) => {
      if (route.request().method() !== "GET") return route.fallback();
      await released;
      await route.fallback();
    });
    await openEditor(page, drawing.id);
    release();
    await page.waitForFunction(
      () =>
        JSON.parse(localStorage.getItem("excalidash-preferences") || "{}")
          .defaultElementStyle?.roughness === 0,
    );
    expect(await drawRectangle(page)).toMatchObject({
      count: 1,
      roughness: 0,
      strokeColor: "#2f9e44",
    });
  });
});
