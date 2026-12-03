// Pre-send downscale, mirroring the app: the browser (App.tsx
// downscaleToJpeg) never sends the raw file — it draws it on a canvas at
// most 1600px on the longest side and sends toDataURL("image/jpeg", 0.85).
// This runs that exact canvas code in Playwright's Chromium, once per
// file, cached for the run. The Worker refuses bodies over 4 MB, so
// callers check the sent body's size against WORKER_BODY_LIMIT_BYTES and
// skip the Ember call when it would be refused.
import { readFileSync } from "node:fs";

export const WORKER_BODY_LIMIT_BYTES = 4 * 1024 * 1024;

export type DownscaledImage = {
  file: string;
  dataUrl: string;
  originalBytes: number;
  sentBytes: number;
};

const cache = new Map<string, Promise<DownscaledImage>>();

// eslint-disable-next-line @typescript-eslint/no-explicit-any
let pagePromise: Promise<any> | null = null;
type Browser = { close(): Promise<void> };
let browser: Browser | undefined;

async function getPage() {
  if (!pagePromise) {
    pagePromise = (async () => {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const pw = (await import("playwright")) as any;
      browser = await pw.chromium.launch();
      return await browser.newPage();
    })();
  }
  return pagePromise;
}

export function downscaleImage(filePath: string): Promise<DownscaledImage> {
  const hit = cache.get(filePath);
  if (hit) return hit;
  const promise = downscale(filePath);
  cache.set(filePath, promise);
  return promise;
}

async function downscale(filePath: string): Promise<DownscaledImage> {
  const buf = readFileSync(filePath);
  const lower = filePath.toLowerCase();
  const mime = lower.endsWith(".png")
    ? "image/png"
    : lower.endsWith(".webp")
      ? "image/webp"
      : lower.endsWith(".gif")
        ? "image/gif"
        : "image/jpeg";
  const name = filePath.split(/[\\/]/).pop() ?? filePath;
  const page = await getPage();
  const dataUrl: string = await page.evaluate(
    async (input: { data: string; type: string; name: string }) => {
      const blob = await (
        await fetch(`data:${input.type};base64,${input.data}`)
      ).blob();
      const file = new File([blob], input.name, { type: input.type });
      const bitmap = await createImageBitmap(file);
      const max = 1600;
      const scale = Math.min(1, max / Math.max(bitmap.width, bitmap.height));
      const width = Math.max(1, Math.round(bitmap.width * scale));
      const height = Math.max(1, Math.round(bitmap.height * scale));
      const canvas = document.createElement("canvas");
      canvas.width = width;
      canvas.height = height;
      const ctx = canvas.getContext("2d");
      if (!ctx) throw new Error("Canvas unavailable");
      ctx.drawImage(bitmap, 0, 0, width, height);
      bitmap.close();
      return canvas.toDataURL("image/jpeg", 0.85);
    },
    { data: buf.toString("base64"), type: mime, name },
  );
  const sentBytes = Buffer.byteLength(dataUrl, "utf8");
  console.log(
    `${name}: original ${buf.length} bytes, sent ${sentBytes} bytes (downscaled JPEG)`,
  );
  return { file: name, dataUrl, originalBytes: buf.length, sentBytes };
}

// Byte length of the JSON body that would be sent to Ember for this image.
export function sentBodyBytes(body: unknown): number {
  return Buffer.byteLength(JSON.stringify(body), "utf8");
}

export function isOverWorkerLimit(bytes: number): boolean {
  return bytes > WORKER_BODY_LIMIT_BYTES;
}

export async function closeDownscaler(): Promise<void> {
  try {
    await browser?.close();
  } finally {
    browser = undefined;
    pagePromise = null;
  }
}
