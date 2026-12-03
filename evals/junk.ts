// Junk inputs: discover bad-* files in evals/inputs/ and generate the blank
// ones in code when missing (white, black, solid color, gradient, noise,
// paper texture) with a tiny PNG writer (no image deps).
import { deflateSync } from "node:zlib";
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";

export type JunkFile = { path: string; name: string; category: string };

const CATEGORIES = ["bad-photo", "bad-blank", "bad-screenshot"] as const;
const IMAGE_EXTS = [".png", ".jpg", ".jpeg", ".webp", ".gif"];

function crc32(buf: Buffer): number {
  let crc = 0xffffffff;
  for (let i = 0; i < buf.length; i++) {
    crc ^= buf[i]!;
    for (let k = 0; k < 8; k++) {
      crc = crc & 1 ? crc >>> 1 ^ 0xedb88320 : crc >>> 1;
    }
  }
  return (crc ^ 0xffffffff) >>> 0;
}

function chunk(type: string, data: Buffer): Buffer {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length);
  const td = Buffer.concat([Buffer.from(type, "ascii"), data]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(td));
  return Buffer.concat([len, td, crc]);
}

function pngRgb(width: number, height: number, pixels: Buffer): Buffer {
  const raw = Buffer.alloc((width * 3 + 1) * height);
  for (let y = 0; y < height; y++) {
    const row = y * (width * 3 + 1);
    raw[row] = 0; // filter: none
    pixels.copy(raw, row + 1, y * width * 3, (y + 1) * width * 3);
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 2; // color type: truecolor RGB
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk("IHDR", ihdr),
    chunk("IDAT", deflateSync(raw)),
    chunk("IEND", Buffer.alloc(0)),
  ]);
}

function noisy(seed: number): () => number {
  let s = seed >>> 0 || 1;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return (s >>> 24) / 255;
  };
}

export function generateBlankPngs(dir: string): string[] {
  mkdirSync(dir, { recursive: true });
  const w = 400;
  const h = 300;
  const made: string[] = [];
  const variants: { name: string; paint: (x: number, y: number, rnd: () => number) => [number, number, number] }[] = [
    { name: "bad-blank-white.png", paint: () => [255, 255, 255] },
    { name: "bad-blank-black.png", paint: () => [0, 0, 0] },
    { name: "bad-blank-color.png", paint: () => [200, 40, 40] },
    {
      name: "bad-blank-gradient.png",
      paint: (x, y) => [Math.floor((x / w) * 255), Math.floor((y / h) * 255), 128],
    },
    {
      name: "bad-blank-noise.png",
      paint: (_x, _y, rnd) => [
        Math.floor(rnd() * 256),
        Math.floor(rnd() * 256),
        Math.floor(rnd() * 256),
      ],
    },
    {
      name: "bad-blank-texture.png",
      paint: (_x, _y, rnd) => {
        const n = Math.floor(235 + rnd() * 20);
        return [n, n - 2, n - 6];
      },
    },
  ];
  for (const v of variants) {
    const path = join(dir, v.name);
    made.push(path);
    if (existsSync(path)) continue;
    const pixels = Buffer.alloc(w * h * 3);
    const rnd = noisy(
      parseInt(createHash("sha256").update(v.name).digest("hex").slice(0, 8), 16),
    );
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        const i = (y * w + x) * 3;
        const [r, g, b] = v.paint(x, y, rnd);
        pixels[i] = r;
        pixels[i + 1] = g;
        pixels[i + 2] = b;
      }
    }
    writeFileSync(path, pngRgb(w, h, pixels));
  }
  return made;
}

export function discoverJunk(dir: string): JunkFile[] {
  // Always generate the blank set so the junk runs have files even when
  // evals/inputs/ is otherwise empty.
  generateBlankPngs(dir);
  const out: JunkFile[] = [];
  if (!existsSync(dir)) return out;
  for (const name of readdirSync(dir).sort()) {
    const lower = name.toLowerCase();
    if (!IMAGE_EXTS.some((e) => lower.endsWith(e))) continue;
    if (!lower.startsWith("bad-")) continue;
    const category = CATEGORIES.find((c) => lower.startsWith(c)) ?? "bad-other";
    out.push({ path: join(dir, name), name, category });
  }
  return out;
}

export type ReferenceFile = { path: string; name: string; paper: "letter" | "4x6" };

export function discoverReferences(dir: string): ReferenceFile[] {
  const out: ReferenceFile[] = [];
  if (!existsSync(dir)) return out;
  for (const name of readdirSync(dir).sort()) {
    const lower = name.toLowerCase();
    if (!IMAGE_EXTS.some((e) => lower.endsWith(e))) continue;
    // Every bad-* file is junk, never a reference — not just the three
    // named categories (e.g. bad-blurry.png, bad-website.JPG).
    if (lower.startsWith("bad-")) continue;
    // Per spec: the sketch is 4x6, the rest Letter.
    const paper: "letter" | "4x6" = lower.includes("sketch") ? "4x6" : "letter";
    out.push({ path: join(dir, name), name, paper });
  }
  return out;
}
