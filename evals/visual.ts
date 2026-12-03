// Visual check after a passing build: render the default order's HTML with
// Playwright at the paper viewport and screenshot it, mirroring the app's
// captureSlip (same paper sizes; screenshots directly, no iframe needed in
// Node). Shares the layout check's browser (one for the whole run, one page
// per render, closed after). Playwright is dynamically imported (via
// layout.ts) so --dry-run never loads it.
import { buildContext, renderTemplate } from "../src/core/liquid";
import type { Shop } from "../src/core/types";
import { getLayoutBrowser } from "./layout";

const PAPER_PX: Record<string, { w: number; h: number }> = {
  letter: { w: 816, h: 1056 },
  "4x6": { w: 384, h: 576 },
};

export async function renderSlipScreenshot(
  source: string,
  paper: "letter" | "4x6",
  images: string[],
  shop: Shop,
): Promise<string> {
  const order =
    shop.orders.find((o) => o.id === shop.defaultOrderId) ?? shop.orders[0]!;
  const html = await renderTemplate(
    source,
    buildContext(shop, order, images),
  );
  const dims = PAPER_PX[paper];
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const browser = (await getLayoutBrowser()) as any;
  const page = await browser.newPage({
    viewport: { width: dims.w, height: dims.h },
  });
  try {
    await page.setContent(html, { waitUntil: "load" });
    await page.waitForTimeout(300);
    const buf: Buffer = await page.screenshot({ type: "png" });
    return `data:image/png;base64,${buf.toString("base64")}`;
  } finally {
    await page.close().catch(() => undefined);
  }
}
