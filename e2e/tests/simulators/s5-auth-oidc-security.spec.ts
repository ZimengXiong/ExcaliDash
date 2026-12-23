import type { Page } from "@playwright/test";
import { openAccountMenu } from "../helpers/sidebar";
import { expect, owner, test } from "./harness";
import { shape } from "./editor";
import {
  OIDC_CLIENT_ID,
  OIDC_CLIENT_SECRET,
  startOidcProvider,
  type OidcProvider,
} from "./oidc-provider";
import { launchStack, type Stack } from "./stack";

const PASSWORD = "Fresh-Sim-Password-123!";

test("a user who must reset their password gets 403 on drawings until they do", async ({
  api,
  guard,
  openApi,
  openSession,
}) => {
  guard.allow(403, /\/api\//);
  const user = await api.createUser({
    email: "reset-me@example.test",
    username: "resetme",
    name: "Rita Reset",
    password: "Initial-Sim-Password-123!",
  });
  const session = await openSession(user);
  const userApi = await openApi(user);
  const drawing = await userApi.createDrawing({
    name: "Before reset",
    elements: [shape("kept", { x: 100, y: 100 }, { index: "a0" })],
  });
  await api.json("PATCH", `/auth/users/${user.id}`, {
    mustResetPassword: true,
  });

  const read = await userApi.request.get(
    userApi.url(`/drawings/${drawing.id}`),
  );
  expect.soft(read.status(), "GET /api/drawings/:id").toBe(403);
  const write = await userApi.send("PUT", `/drawings/${drawing.id}`, {
    name: "Changed without a reset",
  });
  expect.soft(write.status(), "PUT /api/drawings/:id").toBe(403);

  const page = await session.newPage();
  await page.goto(`/editor/${drawing.id}`);
  await expect(
    page.getByRole("heading", { name: "Reset your password" }),
  ).toBeVisible();
  await page.getByLabel("New password", { exact: true }).fill(PASSWORD);
  await page.getByLabel("Confirm new password", { exact: true }).fill(PASSWORD);
  await page.getByRole("button", { name: "Set new password" }).click();
  await expect(page.getByPlaceholder("Search drawings...")).toBeVisible();

  const afterReset = await openApi({ ...user, password: PASSWORD });
  const kept = await afterReset.getDrawing(drawing.id);
  expect.soft(kept.name).toBe("Before reset");
  expect(kept.elements.map(({ id }) => id)).toEqual(["kept"]);
});

test.describe("OIDC", () => {
  let provider: OidcProvider;
  let oidcStack: Stack;

  test.beforeAll(async () => {
    provider = await startOidcProvider({
      subject: "sim-subject",
      email: "oidc-user@example.test",
      name: "Odette Oidc",
    });
    oidcStack = await launchStack({
      authMode: "oidc_enforced",
      seedUsers: false,
      envFrom: ({ baseURL }) => ({
        OIDC_PROVIDER_NAME: "Simulator",
        OIDC_ISSUER_URL: provider.issuer,
        OIDC_CLIENT_ID,
        OIDC_CLIENT_SECRET,
        OIDC_REDIRECT_URI: `${baseURL}/api/auth/oidc/callback`,
      }),
    });
  });

  test.afterAll(async () => {
    await oidcStack?.stop();
    await provider?.stop();
  });

  test("signing out ends the session and stays signed out on reload and in a new tab", async ({
    guard,
    openSession,
  }) => {
    guard.allow(401, /\/api\//);
    const { context } = await openSession(null, {
      baseURL: oidcStack.baseURL,
    });
    const grantsBefore = provider.grants();
    const page = await context.newPage();
    await page.goto("/");
    await page.getByRole("button", { name: "Sign in to IdP" }).click();
    await expect(page.getByPlaceholder("Search drawings...")).toBeVisible();
    expect(provider.grants()).toBe(grantsBefore + 1);

    const expectSignedOut = async (current: Page, moment: string) => {
      await expect
        .soft(
          current
            .getByRole("button", {
              name: /^(Continue with Simulator|Sign in to IdP)$/,
            })
            .or(current.getByRole("heading", { name: "Signed out of IdP" })),
          `sign-in screen ${moment}`,
        )
        .toBeVisible();
      await current.waitForLoadState("networkidle");
      const me = await context.request.get(`${oidcStack.baseURL}/api/auth/me`);
      expect.soft(me.status(), `/auth/me ${moment}`).toBe(401);
      expect
        .soft(provider.grants(), `IdP sign-ins ${moment}`)
        .toBe(grantsBefore + 1);
    };

    await openAccountMenu(page);
    await page.getByRole("button", { name: "Logout", exact: true }).click();
    await expectSignedOut(page, "after signing out");
    await page.reload();
    await expectSignedOut(page, "after reload");
    const newTab = await context.newPage();
    await newTab.goto("/");
    await expectSignedOut(newTab, "in a new tab");
  });
});

test("the Share dialog finds users by username in any letter case", async ({
  api,
  openSession,
}) => {
  await api.createUser({
    email: "quill@example.test",
    username: "MiXedCaseMia",
    name: "Mia Quill",
    password: PASSWORD,
  });
  const drawing = await api.createDrawing({ name: "Shared by username" });
  const session = await openSession(owner);
  const { page } = await session.openTab(drawing.id);
  await page.getByTitle("Share", { exact: true }).click();
  const dialog = page.getByRole("dialog", { name: "Share drawing" });
  const search = dialog.getByPlaceholder("Add people by name or email");
  const result = dialog.getByRole("button", { name: /Mia Quill/ });
  for (const query of ["mixedcasemia", "MIXEDCASEMIA", "MiXedCaseMia"]) {
    await search.fill(query);
    await expect(result, `search for ${query}`).toBeVisible();
    await search.fill("");
    await expect(result).toBeHidden();
  }
  await search.fill("mixedCASE");
  await result.click();
  await expect(
    dialog.getByRole("button", { name: "Access for Mia Quill" }),
  ).toBeVisible();
});

test("collection names keep <draft> and a < b as plain text", async ({
  api,
  openSession,
}) => {
  const session = await openSession(owner);
  const page = await session.newPage();
  const sidebar = page.locator("aside");
  await page.goto("/");
  for (const name of ["Plans <draft>", "a < b"]) {
    await sidebar.getByTitle("New Collection").click();
    await sidebar.getByLabel("Collection name").fill(name);
    const created = page.waitForResponse(
      (response) =>
        response.request().method() === "POST" &&
        response.url().endsWith("/api/collections"),
    );
    await sidebar.getByLabel("Collection name").press("Enter");
    const { id } = await (await created).json();
    const stored = async () =>
      (await api.json<{ id: string; name: string }[]>("GET", "/collections"))
        .filter((collection) => collection.id === id)
        .map((collection) => collection.name);
    expect.soft(await stored(), "created collection").toEqual([name]);
    await page.reload();
    await expect
      .soft(sidebar.getByText(name, { exact: true }))
      .toBeVisible({ timeout: 5_000 });
    const renamed = await api.send("PUT", `/collections/${id}`, {
      name: `${name} & more`,
    });
    expect(renamed.ok()).toBe(true);
    expect
      .soft(await stored(), "renamed collection")
      .toEqual([`${name} & more`]);
  }
});

test("drawing names keep <draft> and a < b as plain text", async ({
  api,
  openSession,
}) => {
  const session = await openSession(owner);
  for (const name of ["Roadmap <draft>", "a < b & c > d"]) {
    const drawing = await api.createDrawing({ name: "Rename me" });
    const { page } = await session.openTab(drawing.id);
    await page.getByRole("heading", { name: "Rename me" }).dblclick();
    await page.getByLabel("Drawing name").fill(name);
    await page.getByLabel("Drawing name").press("Enter");
    await expect
      .poll(async () => (await api.getDrawing(drawing.id)).name)
      .toBe(name);
    await page.reload();
    await expect(
      page.getByRole("heading", { name, exact: true }),
    ).toBeVisible();
    await page.goto("/");
    await expect(
      page.getByRole("button", { name: `Open ${name}` }),
    ).toBeVisible();
    await page.close();
  }
});
