import { editor, expect, expectConverged, owner, test } from "./harness";
import type { ApiClient, Session } from "./harness";
import type { EditorTab } from "./editor";
import {
  createPng,
  createSvg,
  createWebp,
  decodeImage,
  dropImages,
  editorImageHash,
  expectPainted,
  pasteImage,
  sha256,
  type TestImage,
} from "./media";

type Method = "drop" | "paste" | "multi-drop";

const turnOffImageOptimization = async (session: Session) => {
  const page = await session.newPage();
  await page.goto("/settings");
  const toggle = page.getByRole("switch", {
    name: "Toggle image optimization",
  });
  await toggle.click();
  await expect(toggle).toHaveAttribute("aria-checked", "false");
  return page;
};

const liveImages = async (tab: EditorTab) =>
  (await tab.elements()).filter(
    (element) => element.type === "image" && !element.isDeleted,
  );

const storedImage = async (
  api: ApiClient,
  drawingId: string,
  fileId: string,
) => {
  const response = await api.request.get(
    api.url(`/files/${drawingId}/${fileId}`),
  );
  expect(response.status(), "stored image is served").toBe(200);
  return {
    bytes: await response.body(),
    mimeType: response.headers()["content-type"].split(";")[0],
  };
};

const cases: { method: Method; kinds: ("png" | "webp" | "svg")[] }[] = [
  { method: "drop", kinds: ["png"] },
  { method: "drop", kinds: ["webp"] },
  { method: "drop", kinds: ["svg"] },
  { method: "paste", kinds: ["png"] },
  { method: "paste", kinds: ["webp"] },
  { method: "paste", kinds: ["svg"] },
  { method: "multi-drop", kinds: ["png", "webp", "svg"] },
];

for (const { method, kinds } of cases) {
  test(`${method} of a wide ${kinds.join(" + ")} keeps its original size with optimization off`, async ({
    api,
    openApi,
    openSession,
  }) => {
    const drawing = await api.createDrawing({
      name: `S3 ${method} ${kinds.join(" ")}`,
    });
    await api.share(drawing.id, editor);
    const session = await openSession(owner);
    const scratch = await turnOffImageOptimization(session);
    const images: TestImage[] = [];
    for (const kind of kinds) {
      if (kind === "png") images.push(createPng("wide.png", 2000, 400));
      if (kind === "svg") images.push(createSvg("wide.svg", 2400, 480));
      if (kind === "webp")
        images.push(await createWebp(scratch, "wide.webp", 1800, 300));
    }

    const tab = await session.openTab(drawing.id);
    if (method === "paste") await pasteImage(tab, images[0]);
    else await dropImages(tab, images);

    await expect
      .poll(async () => (await liveImages(tab)).length)
      .toBe(images.length);
    await expect
      .poll(
        async () => {
          const saved = await api.getDrawing(drawing.id);
          return saved.elements.filter(
            ({ type, isDeleted, fileId }) =>
              type === "image" &&
              !isDeleted &&
              /^\/api\/files\//.test(saved.files[fileId]?.dataURL ?? ""),
          ).length;
        },
        { timeout: 30_000, message: "images are saved with the drawing" },
      )
      .toBe(images.length);
    const final = await expectConverged(api, session, [tab]);

    const savedImages = final.elements
      .filter(({ type, isDeleted }) => type === "image" && !isDeleted)
      .sort((left, right) => left.y - right.y);
    const hashes = new Map<string, string>();
    for (const [index, element] of savedImages.entries()) {
      const original = images[index];
      const stored = await storedImage(api, drawing.id, element.fileId);
      const decoded = await decodeImage(scratch, stored.bytes, stored.mimeType);
      expect
        .soft(
          `${decoded.width}x${decoded.height}`,
          `${original.name} stored size`,
        )
        .toBe(`${original.width}x${original.height}`);
      if (original.mimeType === "image/png") {
        const expected = await decodeImage(
          scratch,
          original.bytes,
          original.mimeType,
        );
        expect
          .soft(decoded.pixels, `${original.name} pixels`)
          .toBe(expected.pixels);
      }
      expect
        .soft(
          element.width / element.height,
          `${original.name} proportions on the canvas`,
        )
        .toBeCloseTo(original.width / original.height, 1);
      hashes.set(element.fileId, sha256(stored.bytes));
    }

    await tab.page.close();
    const reopened = await session.openTab(drawing.id);
    const otherSession = await openSession(editor);
    const served = new Map<string, number>();
    otherSession.context.on("response", (response) => {
      const match = new RegExp(`/api/files/${drawing.id}/([^/?]+)`).exec(
        response.url(),
      );
      if (match) served.set(match[1], response.status());
    });
    const otherTab = await otherSession.openTab(drawing.id);
    const otherApi = await openApi(editor);
    await reopened.zoomToFit();
    await otherTab.zoomToFit();
    for (const element of savedImages) {
      await expectPainted(reopened, element.id, "painted after reopening");
      await expectPainted(otherTab, element.id, "painted for a second person");
    }
    for (const [fileId, hash] of hashes) {
      for (const [label, current] of [
        ["after reopening", reopened],
        ["for a second person", otherTab],
      ] as const) {
        await expect
          .poll(() => editorImageHash(current, fileId), {
            message: `image bytes ${label}`,
          })
          .toBe(hash);
      }
      expect(served.get(fileId), "second person's image request").toBe(200);
      const again = await storedImage(otherApi, drawing.id, fileId);
      expect(sha256(again.bytes)).toBe(hash);
    }
  });
}
