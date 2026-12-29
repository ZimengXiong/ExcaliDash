import { test, expect, type Page } from "@playwright/test";
import { createDrawing, deleteDrawing } from "./helpers/api";

type ThemeChoice = "Light" | "Dark" | "System";

const themeSelect = (page: Page) =>
  page.getByRole("button", { name: "Theme", exact: true });

const chooseTheme = async (page: Page, choice: ThemeChoice) => {
  await themeSelect(page).click();
  await page.getByRole("option", { name: choice, exact: true }).click();
  await expect(themeSelect(page)).toHaveText(choice);
};

const isDark = (page: Page) =>
  page.locator("html").evaluate((el) => el.classList.contains("dark"));

/**
 * E2E Tests for the theme preference
 *
 * Covers the light/dark/system feature:
 * - Pick a theme on the Settings page
 * - Theme persists across navigation and reloads
 * - "System" follows the OS color scheme, live
 * - An explicit choice ignores the OS color scheme
 * - The OS theme applies before React mounts (no flash)
 */

test.describe("Theme preference", () => {
  test.afterEach(async ({ page }) => {
    await page.goto("/settings");
    await page.waitForLoadState("networkidle");
    const select = themeSelect(page);
    if (await select.isVisible()) {
      const current = (await select.textContent())?.trim();
      if (current && current !== "System") {
        await chooseTheme(page, "System");
      }
    }
  });

  test("should switch theme from Settings page", async ({ page }) => {
    await page.goto("/settings");
    await page.waitForLoadState("networkidle");

    const html = page.locator("html");
    await expect(themeSelect(page)).toBeVisible();

    await chooseTheme(page, "Dark");
    await expect(html).toHaveClass(/dark/);

    await chooseTheme(page, "Light");
    await expect(html).not.toHaveClass(/dark/);
  });

  test("should persist theme across page navigation", async ({ page }) => {
    await page.goto("/settings");
    await page.waitForLoadState("networkidle");

    const html = page.locator("html");
    await chooseTheme(page, "Dark");
    await expect(html).toHaveClass(/dark/);

    await page.goto("/");
    await page.waitForLoadState("networkidle");
    await expect(html).toHaveClass(/dark/);

    await page.goto("/settings");
    await page.waitForLoadState("networkidle");
    await expect(html).toHaveClass(/dark/);
    await expect(themeSelect(page)).toHaveText("Dark");
  });

  test("should persist theme across page reload", async ({ page }) => {
    await page.goto("/settings");
    await page.waitForLoadState("networkidle");

    const html = page.locator("html");
    await chooseTheme(page, "Dark");
    await expect(html).toHaveClass(/dark/);

    await page.reload();
    await page.waitForLoadState("networkidle");
    await expect(html).toHaveClass(/dark/);
    await expect(themeSelect(page)).toHaveText("Dark");
  });

  test("should follow the OS color scheme while set to System", async ({
    page,
  }) => {
    await page.emulateMedia({ colorScheme: "light" });
    await page.goto("/settings");
    await page.waitForLoadState("networkidle");

    const html = page.locator("html");
    // A fresh browser context has no stored choice, so System is the default.
    await expect(themeSelect(page)).toHaveText("System");
    await expect(html).not.toHaveClass(/dark/);

    await page.emulateMedia({ colorScheme: "dark" });
    await expect(html).toHaveClass(/dark/);

    await page.emulateMedia({ colorScheme: "light" });
    await expect(html).not.toHaveClass(/dark/);
  });

  test("should keep an explicit choice when the OS color scheme changes", async ({
    page,
  }) => {
    await page.emulateMedia({ colorScheme: "dark" });
    await page.goto("/settings");
    await page.waitForLoadState("networkidle");

    const html = page.locator("html");
    await expect(html).toHaveClass(/dark/);

    await chooseTheme(page, "Light");
    await expect(html).not.toHaveClass(/dark/);

    await page.emulateMedia({ colorScheme: "light" });
    await page.emulateMedia({ colorScheme: "dark" });
    await expect(html).not.toHaveClass(/dark/);

    await chooseTheme(page, "System");
    await expect(html).toHaveClass(/dark/);
  });

  test("should apply the OS theme before React mounts", async ({ page }) => {
    await page.emulateMedia({ colorScheme: "dark" });

    // Capture the html class as soon as the document is parsed, before any
    // React effect could have run.
    await page.addInitScript(() => {
      document.addEventListener("DOMContentLoaded", () => {
        (window as unknown as { __darkAtLoad?: boolean }).__darkAtLoad =
          document.documentElement.classList.contains("dark");
      });
    });

    await page.goto("/");
    await page.waitForLoadState("networkidle");

    expect(
      await page.evaluate(
        () => (window as unknown as { __darkAtLoad?: boolean }).__darkAtLoad,
      ),
    ).toBe(true);
    expect(await isDark(page)).toBe(true);
  });

  test("should apply dark theme styling to dashboard", async ({ page }) => {
    await page.goto("/settings");
    await page.waitForLoadState("networkidle");

    await chooseTheme(page, "Dark");

    await page.goto("/");
    await page.waitForLoadState("networkidle");

    const body = page.locator("body");
    const bodyBgColor = await body.evaluate((el) => {
      return window.getComputedStyle(el).backgroundColor;
    });

    expect(bodyBgColor).toBeTruthy();
    expect(await isDark(page)).toBe(true);
  });

  test("should apply light theme styling to dashboard", async ({ page }) => {
    await page.goto("/settings");
    await page.waitForLoadState("networkidle");

    const html = page.locator("html");
    await chooseTheme(page, "Light");

    await page.goto("/");
    await page.waitForLoadState("networkidle");

    await expect(html).not.toHaveClass(/dark/);
  });

  test("should preserve exact raster image RGB colors in dark mode while keeping dark canvas and inverted vectors", async ({
    page,
    request,
  }) => {
    const swatches = ["#FBD340", "#FDEA41", "#F5F5F5", "#F3DCC7"];
    await page.goto("/settings");
    await page.waitForLoadState("networkidle");

    await chooseTheme(page, "Dark");
    await expect(page.locator("html")).toHaveClass(/dark/);

    const dataURL = await page.evaluate((colors) => {
      const canvas = document.createElement("canvas");
      canvas.width = 400;
      canvas.height = 100;
      const ctx = canvas.getContext("2d")!;
      colors.forEach((hex, index) => {
        ctx.fillStyle = hex;
        ctx.fillRect(index * 100, 0, 100, 100);
      });
      return canvas.toDataURL("image/png");
    }, swatches);

    const fileId = "dark-mode-rgb-swatch";
    const now = Date.now();
    const drawing = await createDrawing(request, {
      name: `Dark Mode True RGB ${now}`,
      appState: { viewBackgroundColor: "#ffffff" },
      elements: [
        {
          id: "img-swatch",
          type: "image",
          x: 0,
          y: 0,
          width: 400,
          height: 100,
          angle: 0,
          strokeColor: "transparent",
          backgroundColor: "transparent",
          fillStyle: "solid",
          strokeWidth: 1,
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
          updated: now,
          link: null,
          locked: false,
          status: "saved",
          fileId,
          scale: [1, 1],
        },
        {
          id: "vec-rect",
          type: "rectangle",
          x: 0,
          y: 140,
          width: 400,
          height: 80,
          angle: 0,
          strokeColor: "#1e1e1e",
          backgroundColor: "#1e1e1e",
          fillStyle: "solid",
          strokeWidth: 2,
          strokeStyle: "solid",
          roughness: 0,
          opacity: 100,
          groupIds: [],
          frameId: null,
          roundness: null,
          seed: 2,
          version: 1,
          versionNonce: 2,
          isDeleted: false,
          boundElements: null,
          updated: now,
          link: null,
          locked: false,
        },
      ],
      files: {
        [fileId]: {
          id: fileId,
          mimeType: "image/png",
          dataURL,
          created: now,
        },
      },
    });

    try {
      await page.goto(`/editor/${drawing.id}`);
      const excalidraw = page.locator(".excalidraw").first();
      const staticCanvas = excalidraw.locator("canvas.static").first();
      await expect(staticCanvas).toBeVisible();
      await expect(excalidraw).toHaveClass(/theme--dark/);
      await expect(staticCanvas).toHaveCSS("filter", "none");

      // Wait until the embedded image has rendered onto the static canvas and
      // verify background (#121212), raster swatches (exact RGB), and inverted
      // dark-mode vector rectangle (#D3D3D3) directly from the rendered page.
      await expect
        .poll(
          async () => {
            const png = await page.screenshot({ type: "png" });
            return page.evaluate(
              async ({ b64, count }) => {
                const img = new Image();
                img.src = `data:image/png;base64,${b64}`;
                await img.decode();
                const c = document.createElement("canvas");
                c.width = img.width;
                c.height = img.height;
                const ctx = c.getContext("2d")!;
                ctx.drawImage(img, 0, 0);
                const rect = document
                  .querySelector(".excalidraw canvas.static")!
                  .getBoundingClientRect();
                const dpr = img.width / window.innerWidth;
                const toHex = (r: number, g: number, b: number) =>
                  "#" +
                  [r, g, b]
                    .map((v) => v.toString(16).padStart(2, "0"))
                    .join("")
                    .toUpperCase();
                const bgPx = ctx.getImageData(
                  Math.round((rect.left + 24) * dpr),
                  Math.round((rect.top + 80) * dpr),
                  1,
                  1,
                ).data;
                // Scan the interior of the canvas away from floating Excalidraw
                // toolbars and corner controls.
                const x0 = Math.round((rect.left + 160) * dpr);
                const x1 = Math.round((rect.right - 160) * dpr);
                const y0 = Math.round((rect.top + 100) * dpr);
                const y1 = Math.round((rect.bottom - 100) * dpr);
                let minX = x1;
                let maxX = x0;
                let minY = y1;
                let maxY = y0;
                const data = ctx.getImageData(x0, y0, x1 - x0, y1 - y0).data;
                const w = x1 - x0;
                for (let y = 0; y < y1 - y0; y += 2) {
                  for (let x = 0; x < w; x += 2) {
                    const idx = (y * w + x) * 4;
                    if (
                      Math.abs(data[idx] - bgPx[0]) > 8 ||
                      Math.abs(data[idx + 1] - bgPx[1]) > 8 ||
                      Math.abs(data[idx + 2] - bgPx[2]) > 8
                    ) {
                      if (x0 + x < minX) minX = x0 + x;
                      if (x0 + x > maxX) maxX = x0 + x;
                      if (y0 + y < minY) minY = y0 + y;
                      if (y0 + y > maxY) maxY = y0 + y;
                    }
                  }
                }
                if (maxX <= minX || maxY <= minY) {
                  return {
                    bgDark: false,
                    samples: [] as string[],
                    vectorLight: false,
                  };
                }
                // Image sits in the top 100/220 of the combined bounds; vector in the bottom 80/220.
                const totalH = maxY - minY;
                const imgY = Math.round(minY + totalH * (50 / 220));
                const vecY = Math.round(minY + totalH * (180 / 220));
                const spanW = maxX - minX;
                const samples: string[] = [];
                for (let i = 0; i < count; i++) {
                  const sx = Math.round(minX + (spanW * (i + 0.5)) / count);
                  const px = ctx.getImageData(sx, imgY, 1, 1).data;
                  samples.push(toHex(px[0], px[1], px[2]));
                }
                const vecPx = ctx.getImageData(
                  Math.round((minX + maxX) / 2),
                  vecY,
                  1,
                  1,
                ).data;
                return {
                  bgDark: bgPx[0] <= 24 && bgPx[1] <= 24 && bgPx[2] <= 24,
                  samples,
                  vectorLight:
                    vecPx[0] >= 200 && vecPx[1] >= 200 && vecPx[2] >= 200,
                };
              },
              { b64: png.toString("base64"), count: swatches.length },
            );
          },
          { timeout: 10000 },
        )
        .toEqual({
          bgDark: true,
          samples: swatches,
          vectorLight: true,
        });

      // Live Dark -> Light -> Dark toggle inside the editor continues to
      // preserve exact raster RGB colors on the dark canvas.
      await excalidraw.locator(".dropdown-menu-button").first().click();
      await page.getByRole("button", { name: "Light mode" }).click();
      await expect(excalidraw).not.toHaveClass(/theme--dark/);
      await excalidraw.locator(".dropdown-menu-button").first().click();
      await page.getByRole("button", { name: "Dark mode" }).click();
      await expect(excalidraw).toHaveClass(/theme--dark/);
      await expect(staticCanvas).toHaveCSS("filter", "none");
    } finally {
      await deleteDrawing(request, drawing.id);
    }
  });
});
