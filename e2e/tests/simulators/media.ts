import { createHash } from "node:crypto";
import { crc32, deflateSync } from "node:zlib";
import { expect, type Page } from "@playwright/test";
import type { EditorTab } from "./editor";

export type TestImage = {
  name: string;
  mimeType: "image/png" | "image/webp" | "image/svg+xml";
  width: number;
  height: number;
  bytes: Buffer;
};

const BANDS: [number, number, number][] = [
  [224, 49, 49],
  [47, 158, 68],
  [25, 113, 194],
  [245, 159, 0],
  [156, 54, 181],
  [12, 133, 153],
  [232, 89, 12],
  [66, 99, 235],
];

const pngChunk = (type: string, data: Buffer) => {
  const body = Buffer.concat([Buffer.from(type, "latin1"), data]);
  const chunk = Buffer.alloc(body.length + 8);
  chunk.writeUInt32BE(data.length, 0);
  body.copy(chunk, 4);
  chunk.writeUInt32BE(crc32(body), body.length + 4);
  return chunk;
};

export const createPng = (
  name: string,
  width: number,
  height: number,
): TestImage => {
  const header = Buffer.alloc(13);
  header.writeUInt32BE(width, 0);
  header.writeUInt32BE(height, 4);
  header.set([8, 2, 0, 0, 0], 8);
  const rows = Buffer.alloc(height * (1 + width * 3));
  for (let y = 0; y < height; y += 1) {
    const row = y * (1 + width * 3) + 1;
    for (let x = 0; x < width; x += 1) {
      const band = BANDS[Math.floor((x / width) * BANDS.length)];
      const noise = (x ^ y) & 7;
      rows.set(
        band.map((channel) => Math.min(255, channel + noise)),
        row + x * 3,
      );
    }
  }
  return {
    name,
    mimeType: "image/png",
    width,
    height,
    bytes: Buffer.concat([
      Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
      pngChunk("IHDR", header),
      pngChunk("IDAT", deflateSync(rows)),
      pngChunk("IEND", Buffer.alloc(0)),
    ]),
  };
};

export const createSvg = (
  name: string,
  width: number,
  height: number,
): TestImage => ({
  name,
  mimeType: "image/svg+xml",
  width,
  height,
  bytes: Buffer.from(
    `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}">${BANDS.map(
      (band, index) =>
        `<rect x="${(index * width) / BANDS.length}" width="${width / BANDS.length}" height="${height}" fill="rgb(${band.join(",")})"/>`,
    ).join("")}</svg>`,
  ),
});

export const createWebp = async (
  page: Page,
  name: string,
  width: number,
  height: number,
): Promise<TestImage> => {
  const base64 = await page.evaluate(
    async ({ width, height, bands }) => {
      const canvas = document.createElement("canvas");
      canvas.width = width;
      canvas.height = height;
      const context = canvas.getContext("2d")!;
      bands.forEach((band, index) => {
        context.fillStyle = `rgb(${band.join(",")})`;
        context.fillRect(
          (index * width) / bands.length,
          0,
          width / bands.length,
          height,
        );
      });
      const blob = await new Promise<Blob>((resolve) =>
        canvas.toBlob((value) => resolve(value!), "image/webp", 0.9),
      );
      let binary = "";
      for (const byte of new Uint8Array(await blob.arrayBuffer()))
        binary += String.fromCharCode(byte);
      return btoa(binary);
    },
    { width, height, bands: BANDS },
  );
  const bytes = Buffer.from(base64, "base64");
  if (bytes.subarray(8, 12).toString("latin1") !== "WEBP") {
    throw new Error("Chromium did not encode a WebP image");
  }
  return { name, mimeType: "image/webp", width, height, bytes };
};

const transferFiles = (page: Page, images: TestImage[]) =>
  page.evaluateHandle(
    (files) => {
      const transfer = new DataTransfer();
      for (const { name, mimeType, base64 } of files) {
        const bytes = Uint8Array.from(atob(base64), (character) =>
          character.charCodeAt(0),
        );
        transfer.items.add(new File([bytes], name, { type: mimeType }));
      }
      return transfer;
    },
    images.map(({ name, mimeType, bytes }) => ({
      name,
      mimeType,
      base64: bytes.toString("base64"),
    })),
  );

export const dropImages = async (tab: EditorTab, images: TestImage[]) => {
  const dataTransfer = await transferFiles(tab.page, images);
  const box = (await tab.canvas.boundingBox())!;
  const init = {
    dataTransfer,
    clientX: box.x + box.width / 2,
    clientY: box.y + box.height / 2,
  };
  for (const type of ["dragenter", "dragover", "drop"]) {
    await tab.canvas.dispatchEvent(type, init);
  }
};

export const pasteImage = async (tab: EditorTab, image: TestImage) => {
  const box = (await tab.canvas.boundingBox())!;
  await tab.page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
  const clipboardData = await transferFiles(tab.page, [image]);
  await tab.page.evaluate((data) => {
    document.dispatchEvent(
      new ClipboardEvent("paste", {
        clipboardData: data,
        bubbles: true,
        cancelable: true,
      }),
    );
  }, clipboardData);
};

export type DecodedImage = {
  width: number;
  height: number;
  pixels: string;
};

export const decodeImage = (
  page: Page,
  bytes: Buffer,
  mimeType: string,
): Promise<DecodedImage> =>
  page.evaluate(
    async ({ base64, mimeType }) => {
      const image = new Image();
      image.src = `data:${mimeType};base64,${base64}`;
      await image.decode();
      const canvas = document.createElement("canvas");
      canvas.width = image.naturalWidth;
      canvas.height = image.naturalHeight;
      const context = canvas.getContext("2d")!;
      context.drawImage(image, 0, 0);
      const { data } = context.getImageData(0, 0, canvas.width, canvas.height);
      const digest = await crypto.subtle.digest("SHA-256", data);
      return {
        width: image.naturalWidth,
        height: image.naturalHeight,
        pixels: Array.from(new Uint8Array(digest), (byte) =>
          byte.toString(16).padStart(2, "0"),
        ).join(""),
      };
    },
    { base64: bytes.toString("base64"), mimeType },
  );

export const editorImageHash = (
  tab: EditorTab,
  fileId: string,
): Promise<string | null> =>
  tab.page.evaluate(async (id) => {
    const file = (window as any).__EXCALIDASH_EXCALIDRAW_API__.getFiles()[id];
    if (!file?.dataURL) return null;
    const response = await fetch(file.dataURL);
    if (!response.ok) return null;
    const digest = await crypto.subtle.digest(
      "SHA-256",
      await response.arrayBuffer(),
    );
    return Array.from(new Uint8Array(digest), (byte) =>
      byte.toString(16).padStart(2, "0"),
    ).join("");
  }, fileId);

export const expectPainted = (
  tab: EditorTab,
  elementId: string,
  message: string,
) =>
  expect
    .poll(
      () =>
        tab.page.evaluate(
          ({ id, bands }) => {
            const api = (window as any).__EXCALIDASH_EXCALIDRAW_API__;
            const element = api
              .getSceneElements()
              .find((candidate: any) => candidate.id === id);
            const canvas = document.querySelector<HTMLCanvasElement>(
              "canvas.excalidraw__canvas.static",
            );
            if (!element || !canvas) return ["not on the canvas"];
            const state = api.getAppState();
            const ratio = canvas.width / canvas.clientWidth;
            const context = canvas.getContext("2d")!;
            return bands.flatMap((band, index) => {
              const x =
                element.x + (element.width * (index + 0.5)) / bands.length;
              const y = element.y + element.height / 2;
              const [red, green, blue] = context.getImageData(
                Math.round((x + state.scrollX) * state.zoom.value * ratio),
                Math.round((y + state.scrollY) * state.zoom.value * ratio),
                1,
                1,
              ).data;
              const distance = Math.max(
                Math.abs(red - band[0]),
                Math.abs(green - band[1]),
                Math.abs(blue - band[2]),
              );
              return distance <= 24
                ? []
                : [`band ${index} is rgb(${red},${green},${blue})`];
            });
          },
          { id: elementId, bands: BANDS },
        ),
      { message },
    )
    .toEqual([]);

export const sha256 = (bytes: Buffer): string =>
  createHash("sha256").update(bytes).digest("hex");
