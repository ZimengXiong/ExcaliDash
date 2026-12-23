import { expect, expectConverged, liveIds, owner, test } from "./harness";
import { shape } from "./editor";

const elementA = shape("element-a", { x: 100, y: 120 }, { index: "a0" });
const elementB = shape("element-b", { x: 340, y: 120 }, { index: "a1" });
const DRAWING_SAVE = /\/api\/drawings\/[^/?]+$/;

test.beforeEach(({ guard }) => guard.allow(409, DRAWING_SAVE));

test("an element removed through the API stays removed when an open tab saves (#378)", async ({
  api,
  openSession,
}) => {
  const drawing = await api.createDrawing({
    name: "S1 API removal",
    elements: [elementA, elementB],
  });
  const session = await openSession(owner);
  const tabA = await session.openTab(drawing.id);
  const tabB = await session.openTab(drawing.id);

  await api.putScene(drawing.id, (elements) =>
    elements
      .filter((element) => element.id !== elementB.id)
      .map((element) => ({
        ...element,
        y: 300,
        version: element.version + 1,
        updated: Date.now(),
      })),
  );
  for (const tab of [tabA, tabB]) {
    await expect
      .poll(async () => (await tab.element(elementA.id))?.y, {
        message: "the API save reaches the open tab",
      })
      .toBe(300);
  }

  await tabA.page.bringToFront();
  const elementC = await tabA.draw("rectangle", {
    x: 340,
    y: 300,
    width: 120,
    height: 80,
  });
  await expect
    .poll(async () => liveIds(await api.getDrawing(drawing.id)))
    .toContain(elementC);

  const final = await expectConverged(api, session, [tabA, tabB]);
  expect(liveIds(final)).toEqual([elementA.id, elementC].sort());
});

test("restoring an older version survives an edit from another open tab", async ({
  api,
  openSession,
}) => {
  const drawing = await api.createDrawing({
    name: "S1 history restore",
    elements: [elementA],
  });
  const session = await openSession(owner);
  const tabA = await session.openTab(drawing.id);
  const tabB = await session.openTab(drawing.id);

  await tabA.page.bringToFront();
  const addedLater = await tabA.draw("rectangle", {
    x: 340,
    y: 120,
    width: 120,
    height: 80,
  });
  await expect.poll(() => tabB.liveIds()).toContain(addedLater);
  await expect
    .poll(async () => liveIds(await api.getDrawing(drawing.id)))
    .toContain(addedLater);

  await tabA.page.getByTitle("Version History").click();
  const history = tabA.page.getByRole("dialog", { name: "Version history" });
  await history
    .getByText(`Version ${drawing.version}`, { exact: true })
    .click();
  await history.getByRole("button", { name: "Restore" }).click();
  await tabA.waitForReload(() =>
    history.getByRole("button", { name: "Confirm?" }).click(),
  );
  await expect.poll(() => tabA.liveIds()).toEqual([elementA.id]);
  expect(liveIds(await api.getDrawing(drawing.id))).toEqual([elementA.id]);

  await tabB.reaches([elementA.id], 5_000);
  await tabB.page.bringToFront();
  const editedAfterRestore = await tabB.draw("ellipse", {
    x: 100,
    y: 320,
    width: 120,
    height: 80,
  });
  await expect
    .poll(async () => liveIds(await api.getDrawing(drawing.id)))
    .toContain(editedAfterRestore);

  const final = await expectConverged(api, session, [tabA, tabB]);
  expect(liveIds(final)).toEqual([elementA.id, editedAfterRestore].sort());
});

test("an unsaved local edit survives while an unrelated element is removed on the server", async ({
  api,
  openSession,
}) => {
  const drawing = await api.createDrawing({
    name: "S1 unsaved local edit",
    elements: [elementA, elementB],
  });
  const session = await openSession(owner);
  const tabA = await session.openTab(drawing.id);
  const tabB = await session.openTab(drawing.id);

  let release = () => {};
  const released = new Promise<void>((resolve) => (release = resolve));
  let held = () => {};
  const saveHeld = new Promise<void>((resolve) => (held = resolve));
  await tabA.page.route(DRAWING_SAVE, async (route) => {
    if (route.request().method() === "PUT") {
      held();
      await released;
    }
    await route.continue();
  });

  await tabA.page.bringToFront();
  await tabA.dragFilled(elementA.id, 0, 220);
  await saveHeld;
  const edited = (await tabA.element(elementA.id))!;
  expect(edited.y).toBeGreaterThan(300);

  await api.putScene(drawing.id, (elements) =>
    elements.filter((element) => element.id !== elementB.id),
  );
  release();

  await expect
    .poll(async () => {
      const saved = await api.getDrawing(drawing.id);
      return saved.elements.find(({ id }) => id === elementA.id)?.y;
    })
    .toBe(edited.y);

  const final = await expectConverged(api, session, [tabA, tabB]);
  expect(liveIds(final)).toEqual([elementA.id]);
  expect(final.elements.find(({ id }) => id === elementA.id)?.y).toBe(edited.y);
});
