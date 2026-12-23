import type { Page } from "@playwright/test";
import { openAccountMenu } from "../helpers/sidebar";
import {
  editor,
  expect,
  expectConverged,
  liveIds,
  owner,
  test,
  type SimUser,
} from "./harness";
import { EditorTab, SCENE_SAVE } from "./editor";

const signIn = async (page: Page, user: SimUser) => {
  await page.goto("/login");
  await page.getByLabel("Email address", { exact: true }).fill(user.email);
  await page.getByLabel("Password", { exact: true }).fill(user.password);
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  await expect(page.getByPlaceholder("Search drawings...")).toBeVisible();
};

const card = (page: Page, name: string) =>
  page.getByRole("button", { name: `Open ${name}`, exact: true });

const chooseFromCard = async (page: Page, name: string, action: string) => {
  await page
    .getByRole("heading", { name, exact: true })
    .click({ button: "right" });
  await page.getByRole("button", { name: action, exact: true }).click();
};

const untilSaved = async (
  page: Page,
  method: "PUT" | "PATCH",
  path: RegExp,
  action: () => Promise<void>,
) => {
  const saved = page.waitForResponse(
    (response) =>
      response.request().method() === method &&
      path.test(new URL(response.url()).pathname),
  );
  await action();
  expect((await saved).ok()).toBe(true);
};

const chooseLanguage = (page: Page, control: string, option: string) =>
  untilSaved(page, "PUT", /\/auth\/preferences$/, async () => {
    await page.getByRole("button", { name: control, exact: true }).click();
    await page.getByRole("option", { name: option }).click();
  });

const openTrash = async (page: Page) => {
  await openAccountMenu(page);
  await page.getByRole("button", { name: "Trash", exact: true }).click();
  await expect(page).toHaveURL(/id=trash/);
};

test("sign in, draw, rename, switch language, share, hide, inspect history, trash and restore", async ({
  api,
  guard,
  openSession,
}, testInfo) => {
  test.setTimeout(180_000);
  guard.allow(401, /\/api\/auth\/(me|refresh)$/);
  guard.allow(409, SCENE_SAVE);
  const name = `Team roadmap ${testInfo.repeatEachIndex + 1}`;
  const ownerSession = await openSession(null);
  const page = await ownerSession.newPage();
  let drawingId = "";
  let rectangle = "";
  let ellipse = "";
  let ownerTab!: EditorTab;

  await test.step("the owner signs in and draws", async () => {
    await signIn(page, owner);
    await page.getByRole("button", { name: "New Drawing" }).click();
    await expect(page).toHaveURL(/\/editor\/[^/]+$/);
    drawingId = new URL(page.url()).pathname.split("/").pop()!;
    ownerTab = new EditorTab(page, drawingId);
    await ownerTab.open();
    rectangle = await ownerTab.draw("rectangle", {
      x: 350,
      y: 150,
      width: 160,
      height: 100,
    });
    ellipse = await ownerTab.draw("ellipse", {
      x: 600,
      y: 150,
      width: 140,
      height: 100,
    });
    await expect
      .poll(async () => liveIds(await api.getDrawing(drawingId)))
      .toEqual([rectangle, ellipse].sort());
  });

  await test.step("the owner renames the drawing", async () => {
    await page.getByRole("heading", { level: 1 }).dblclick();
    await page.getByLabel("Drawing name").fill(name);
    await page.getByLabel("Drawing name").press("Enter");
    await expect(
      page.getByRole("heading", { name, exact: true }),
    ).toBeVisible();
    await expect
      .poll(async () => (await api.getDrawing(drawingId)).name)
      .toBe(name);
  });

  await test.step("the owner switches the interface language and back", async () => {
    await page.goto("/settings");
    await expect(
      page.getByRole("heading", { name: "Settings", exact: true }),
    ).toBeVisible();
    await chooseLanguage(page, "Language", "简体中文");
    await expect(page.getByText("全部绘图", { exact: true })).toBeVisible();
    await expect(page.locator("html")).toHaveAttribute("lang", "zh-CN");
    await page.reload();
    await expect(page.getByText("全部绘图", { exact: true })).toBeVisible();
    await chooseLanguage(page, "语言", "English");
    await expect(page.getByText("All Drawings", { exact: true })).toBeVisible();
  });

  await test.step("the owner shares the drawing for editing", async () => {
    await ownerTab.open();
    await page.getByTitle("Share", { exact: true }).click();
    const dialog = page.getByRole("dialog", { name: "Share drawing" });
    await dialog
      .getByRole("button", { name: "Permission for new people" })
      .click();
    await page.getByRole("option", { name: "Can edit" }).click();
    await dialog
      .getByPlaceholder("Add people by name or email")
      .fill(editor.name);
    await dialog.getByRole("button", { name: new RegExp(editor.name) }).click();
    await expect(
      dialog.getByRole("button", { name: `Access for ${editor.name}` }),
    ).toHaveText("Editor");
    await page.mouse.click(400, 600);
    await expect(dialog).toBeHidden();
  });

  const guestSession = await openSession(null);
  const guestPage = await guestSession.newPage();

  await test.step("the second user edits and both editors agree", async () => {
    await signIn(guestPage, editor);
    await guestPage.getByRole("button", { name: "Shared with me" }).click();
    await card(guestPage, name).click();
    await expect(guestPage).toHaveURL(new RegExp(`/editor/${drawingId}$`));
    const guestTab = new EditorTab(guestPage, drawingId);
    await guestTab.open();
    const diamond = await guestTab.draw("diamond", {
      x: 350,
      y: 320,
      width: 160,
      height: 100,
    });
    await expect.poll(() => ownerTab.liveIds()).toContain(diamond);
    const final = await expectConverged(api, ownerSession, [
      ownerTab,
      guestTab,
    ]);
    expect(liveIds(final)).toEqual([rectangle, ellipse, diamond].sort());
  });

  await test.step("the second user hides and unhides the shared drawing", async () => {
    await guestPage.goto("/collections?id=shared");
    await expect(card(guestPage, name)).toBeVisible();
    await untilSaved(guestPage, "PATCH", /\/shared-visibility$/, () =>
      chooseFromCard(guestPage, name, "Hide from my list"),
    );
    await expect(card(guestPage, name)).toHaveCount(0);
    await guestPage.reload();
    await expect(
      guestPage.getByPlaceholder("Search drawings..."),
    ).toBeVisible();
    await expect(card(guestPage, name)).toHaveCount(0);
    const showHidden = guestPage.getByRole("switch", {
      name: "Show hidden",
      exact: true,
    });
    await showHidden.click();
    await expect(showHidden).toHaveAttribute("aria-checked", "true");
    await expect(card(guestPage, name)).toBeVisible();
    await untilSaved(guestPage, "PATCH", /\/shared-visibility$/, () =>
      chooseFromCard(guestPage, name, "Unhide"),
    );
    await showHidden.click();
    await expect(showHidden).toHaveAttribute("aria-checked", "false");
    await expect(card(guestPage, name)).toBeVisible();
    await guestPage.reload();
    await expect(card(guestPage, name)).toBeVisible();
  });

  await test.step("the owner inspects the version history without changing the drawing", async () => {
    const before = await api.getDrawing(drawingId);
    await page.getByTitle("Version History").click();
    const history = page.getByRole("dialog", { name: "Version history" });
    await history
      .getByText(/^Version \d+$/)
      .last()
      .click();
    await expect(
      history.getByRole("button", { name: "Restore" }),
    ).toBeVisible();
    await history
      .getByRole("button", { name: "Close version history" })
      .click();
    await expect(history).toBeHidden();
    expect(await ownerTab.liveIds()).toEqual(liveIds(before));
    expect((await api.getDrawing(drawingId)).version).toBe(before.version);
  });

  await test.step("the owner trashes and restores the drawing", async () => {
    const before = await api.getDrawing(drawingId);
    await page.goto("/");
    await expect(card(page, name)).toBeVisible();
    await untilSaved(page, "PUT", /\/drawings\/[^/]+$/, () =>
      chooseFromCard(page, name, "Delete"),
    );
    await expect(card(page, name)).toHaveCount(0);
    await openTrash(page);
    await expect(
      page.getByRole("heading", { name, exact: true }),
    ).toBeVisible();
    await page
      .getByRole("heading", { name, exact: true })
      .click({ button: "right" });
    await page.getByRole("button", { name: "Move to..." }).hover();
    await untilSaved(page, "PUT", /\/drawings\/[^/]+$/, () =>
      page.getByTestId("collection-option-unorganized").last().click(),
    );
    await expect(page.getByRole("heading", { name, exact: true })).toHaveCount(
      0,
    );
    await page.goto("/");
    await expect(card(page, name)).toBeVisible();
    await card(page, name).click();
    const restored = new EditorTab(page, drawingId);
    await restored.open();
    expect(await restored.liveIds()).toEqual(liveIds(before));
  });
});
