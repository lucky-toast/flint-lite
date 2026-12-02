import { Liquid } from "liquidjs";
import type { Order, Shop } from "./types";

export type RenderContext = {
  shop: { name: string; platform: Shop["platform"] };
  assets: Record<string, string>;
  order: Order;
};

/** Grey placeholder image with a "?" for an unknown/extra image name. */
export function placeholderImage(): string {
  const svg =
    "<svg xmlns='http://www.w3.org/2000/svg' width='200' height='80'>" +
    "<rect width='100%' height='100%' fill='#9aa0a6'/>" +
    "<text x='50%' y='58%' font-family='sans-serif' font-size='48' fill='#ffffff' " +
    "text-anchor='middle' dominant-baseline='middle'>?</text></svg>";
  return "data:image/svg+xml," + encodeURIComponent(svg);
}

/** One shared LiquidJS environment. No DOM, no file system, no partials. */
export function createLiquidEngine(): Liquid {
  return new Liquid({
    strictVariables: true,
    strictFilters: true,
  });
}

export function buildContext(
  shop: Shop,
  order: Order,
  extraImageNames: string[] = [],
): RenderContext {
  const assets: Record<string, string> = { ...shop.assets };
  for (const name of extraImageNames) {
    if (!(name in assets)) {
      assets[name] = placeholderImage();
    }
  }
  return {
    shop: { name: shop.name, platform: shop.platform },
    assets,
    order,
  };
}

export async function renderTemplate(
  source: string,
  ctx: RenderContext,
): Promise<string> {
  const engine = createLiquidEngine();
  return engine.parseAndRender(source, ctx);
}

export type ValidationResult = { ok: true } | { ok: false; error: string };

export function validateTemplate(
  source: string,
  shop: Shop,
  extraImageNames: string[] = [],
): ValidationResult {
  const engine = createLiquidEngine();

  let tpl;
  try {
    tpl = engine.parse(source);
  } catch (err) {
    return { ok: false, error: messageOf(err) };
  }

  for (const order of shop.orders) {
    try {
      engine.renderSync(tpl, buildContext(shop, order, extraImageNames));
    } catch (err) {
      return {
        ok: false,
        error: `Order ${order.id}: ${messageOf(err)}`,
      };
    }
  }

  return { ok: true };
}

function messageOf(err: unknown): string {
  return err instanceof Error ? err.message : String(err);
}
