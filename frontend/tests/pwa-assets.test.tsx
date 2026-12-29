import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";

const frontendDir = resolve(__dirname, "..");
const publicDir = resolve(frontendDir, "public");

const PNG_SIGNATURE = Buffer.from([
  0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a,
]);

function readPngDimensions(filePath: string): {
  width: number;
  height: number;
} {
  const buf = readFileSync(filePath);
  expect(buf.subarray(0, 8).equals(PNG_SIGNATURE)).toBe(true);
  return {
    width: buf.readUInt32BE(16),
    height: buf.readUInt32BE(20),
  };
}

describe("PWA manifest and icon assets", () => {
  it("provides a valid web app manifest with verified PNG icons", () => {
    const manifestPath = resolve(publicDir, "manifest.webmanifest");
    const manifest = JSON.parse(readFileSync(manifestPath, "utf8")) as {
      name: string;
      short_name: string;
      start_url: string;
      display: string;
      icons: Array<{
        src: string;
        sizes: string;
        type: string;
        purpose?: string;
      }>;
    };

    expect(manifest.name).toBe("ExcaliDash");
    expect(manifest.short_name).toBe("ExcaliDash");
    expect(manifest.display).toBe("standalone");
    expect(manifest.start_url).toBeTruthy();

    const byKey = new Map(
      manifest.icons.map((icon) => [
        `${icon.sizes}:${icon.purpose ?? "any"}`,
        icon,
      ]),
    );
    expect(byKey.has("192x192:any")).toBe(true);
    expect(byKey.has("512x512:any")).toBe(true);
    expect(byKey.has("512x512:maskable")).toBe(true);

    for (const icon of manifest.icons) {
      expect(icon.type).toBe("image/png");
      const [expectedW, expectedH] = icon.sizes.split("x").map(Number);
      const dims = readPngDimensions(
        resolve(publicDir, icon.src.replace(/^\/+/, "")),
      );
      expect(dims).toEqual({ width: expectedW, height: expectedH });
    }
  });

  it("links the manifest and raster/SVG icons from index.html", () => {
    const html = readFileSync(resolve(frontendDir, "index.html"), "utf8");

    expect(html).toContain(
      '<link rel="icon" type="image/svg+xml" href="/favicon.svg" />',
    );
    expect(html).toContain(
      '<link rel="icon" type="image/png" sizes="32x32" href="/favicon-32x32.png" />',
    );
    expect(html).toContain(
      '<link rel="icon" href="/favicon.ico" sizes="any" />',
    );
    expect(html).toContain(
      '<link rel="apple-touch-icon" sizes="180x180" href="/apple-touch-icon.png" />',
    );
    expect(html).toContain(
      '<link rel="manifest" href="/manifest.webmanifest" />',
    );

    expect(readPngDimensions(resolve(publicDir, "favicon-32x32.png"))).toEqual({
      width: 32,
      height: 32,
    });
    expect(
      readPngDimensions(resolve(publicDir, "apple-touch-icon.png")),
    ).toEqual({
      width: 180,
      height: 180,
    });

    // Verify ICO header (reserved=0, type=1, count>=1)
    const ico = readFileSync(resolve(publicDir, "favicon.ico"));
    expect(ico.readUInt16LE(0)).toBe(0);
    expect(ico.readUInt16LE(2)).toBe(1);
    expect(ico.readUInt16LE(4)).toBeGreaterThanOrEqual(3);
  });

  it("serves manifest.webmanifest with application/manifest+json in nginx", () => {
    const nginx = readFileSync(
      resolve(frontendDir, "nginx.conf.template"),
      "utf8",
    );
    const start = nginx.indexOf("location = /manifest.webmanifest {");
    expect(start).not.toBe(-1);
    const block = nginx.slice(start, nginx.indexOf("}", start));
    expect(block).toContain("default_type application/manifest+json;");
    expect(block).toContain('add_header Cache-Control "no-cache" always;');
    expect(block).toContain(
      'add_header X-Content-Type-Options "nosniff" always;',
    );
  });
});
