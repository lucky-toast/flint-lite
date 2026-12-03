// Layout check: render the slip for every example order in Playwright's
// Chromium (same rendering as the visual check) at the paper's size, with
// placeholder images exactly as the app shows them. Fails when the content
// is wider than the page, when any visible element sticks out past the
// page's left/right edge, or when the slip grows a page versus the template
// the step started from. No Ember calls; one shared browser for the whole
// run, one page per check (closed after). Playwright is dynamically
// imported so --dry-run never loads it.
import { buildContext, renderTemplate } from "../src/core/liquid";
import type { Shop } from "../src/core/types";

const PAPER_PX: Record<string, { w: number; h: number }> = {
  // Paper size at 96 px per inch: Letter 8.5x11 in, 4x6 4x6 in.
  letter: { w: 816, h: 1056 },
  "4x6": { w: 384, h: 576 },
};

export type LayoutResult = {
  ok: boolean;
  reason: string;
};

// eslint-disable-next-line @typescript-eslint/no-explicit-any
let browserPromise: Promise<any> | null = null;
type Browser = { close(): Promise<void> };

export async function getLayoutBrowser(): Promise<Browser> {
  if (!browserPromise) {
    browserPromise = (async () => {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const pw = (await import("playwright")) as any;
      return await pw.chromium.launch();
    })();
  }
  return browserPromise;
}

export async function closeLayoutBrowser(): Promise<void> {
  const b = await browserPromise.catch(() => null);
  await b?.close().catch(() => undefined);
  browserPromise = null;
}

type Measure = {
  contentHeight: number;
  scrollWidth: number;
  clientWidth: number;
  offenders: { desc: string; left: number; right: number }[];
};

async function measureOrder(
  browser: Browser,
  html: string,
  dims: { w: number; h: number },
): Promise<Measure> {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const b = browser as any;
  const page = await b.newPage({ viewport: { width: dims.w, height: dims.h } });
  try {
    await page.setContent(html, { waitUntil: "load" });
    return (await page.evaluate(async () => {
      // Same page-height measure the app uses for its dashed page lines
      // (captureSlip.ts measureSlipHeight); wait for images first as it does.
      const images = Array.from(document.images);
      await Promise.all(
        images.map(async (img) => {
          if (img.complete && img.naturalWidth > 0) return;
          await img.decode().catch(() => undefined);
        }),
      );
      const contentHeight = Math.max(
        document.documentElement.scrollHeight,
        document.body?.scrollHeight ?? 0,
      );
      const vw = window.innerWidth;
      const offenders: { desc: string; left: number; right: number }[] = [];
      for (const el of Array.from(document.querySelectorAll("*"))) {
        const style = getComputedStyle(el);
        if (style.display === "none" || style.visibility === "hidden") continue;
        const rect = el.getBoundingClientRect();
        if (rect.width === 0 && rect.height === 0) continue;
        const tol = 1;
        if (rect.left < -tol || rect.right > vw + tol) {
          const cls =
            typeof el.className === "string" && el.className.trim()
              ? `.${el.className.trim().split(/\s+/).join(".")}`
              : "";
          const text = (el.textContent ?? "").trim().slice(0, 40);
          offenders.push({
            desc: `${el.tagName.toLowerCase()}${cls}${text ? ` "${text}…"` : ""} [${Math.round(rect.left)}..${Math.round(rect.right)}]`,
            left: Math.round(rect.left),
            right: Math.round(rect.right),
          });
        }
      }
      return {
        contentHeight,
        scrollWidth: document.documentElement.scrollWidth,
        clientWidth: vw,
        offenders: offenders.slice(0, 5),
      };
    })) as Measure;
  } finally {
    await page.close().catch(() => undefined);
  }
}

function pageCount(contentHeight: number, pageH: number): number {
  return Math.max(1, Math.ceil(contentHeight / pageH));
}

// Check the slip built from `afterSource` against `beforeSource` (the
// template/source the step started from). For a fresh build pass a null
// beforeSource: overflow still fails, page growth is not checked.
export async function runLayoutCheck(
  afterSource: string,
  beforeSource: string | null,
  paper: "letter" | "4x6",
  images: string[],
  shop: Shop,
): Promise<LayoutResult> {
  const dims = PAPER_PX[paper];
  const browser = await getLayoutBrowser();
  const details: string[] = [];
  for (const order of shop.orders) {
    const afterHtml = await renderTemplate(
      afterSource,
      buildContext(shop, order, images),
    );
    const m = await measureOrder(browser, afterHtml, dims);
    const afterPages = pageCount(m.contentHeight, dims.h);
    let beforePages: number | null = null;
    if (beforeSource !== null) {
      const beforeHtml = await renderTemplate(
        beforeSource,
        buildContext(shop, order, images),
      );
      const bm = await measureOrder(browser, beforeHtml, dims);
      beforePages = pageCount(bm.contentHeight, dims.h);
    }
    const pagesLabel =
      beforePages === null
        ? `pages=${afterPages}`
        : `pages ${beforePages}->${afterPages}`;
    const fails: string[] = [];
    if (m.scrollWidth > m.clientWidth) {
      fails.push(
        `content wider than page (scrollWidth ${m.scrollWidth}px > page ${m.clientWidth}px)`,
      );
    }
    if (m.offenders.length > 0) {
      fails.push(`sticks out past page edge: ${m.offenders.map((o) => o.desc).join("; ")}`);
    }
    if (beforePages !== null && afterPages > beforePages) {
      fails.push(`grew a page (${beforePages}->${afterPages})`);
    }
    if (fails.length > 0) {
      details.push(`${order.label}: ${fails.join("; ")}; ${pagesLabel}`);
    } else {
      details.push(`${order.label}: ok (${pagesLabel})`);
    }
  }
  const failed = details.filter((d) => !d.includes(": ok ("));
  if (failed.length === 0) {
    return { ok: true, reason: `layout ok: ${details.join("; ")}` };
  }
  return { ok: false, reason: `layout failed: ${failed.join("; ")}` };
}
