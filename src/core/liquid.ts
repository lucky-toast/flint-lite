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

/** Find a `for`/`tablerow` tag whose collection uses a filter (a `|` after
 * `in`, outside quotes). Returns the full offending tag. */
function findFilteredLoopTag(source: string): { tag: string; kind: string } | null {
  // Content of {% raw %} / {% comment %} blocks is literal, not code.
  const code = source
    .replace(/\{%-?\s*raw\b[\s\S]*?\{%-?\s*endraw\s*-?%\}/g, "")
    .replace(/\{%-?\s*comment\b[\s\S]*?\{%-?\s*endcomment\s*-?%\}/g, "");
  const tagPattern = /\{%-?\s*(for|tablerow)\b([\s\S]*?)-?%\}/g;
  let match: RegExpExecArray | null;
  while ((match = tagPattern.exec(code)) !== null) {
    const tag = match[0];
    const kind = match[1]!;
    const inner = match[2]!;
    const inMatch = findWordOutsideQuotes(inner, "in");
    if (inMatch === null) continue;
    const afterIn = inner.slice(inMatch + 2);
    if (hasPipeOutsideQuotes(afterIn)) {
      return { tag, kind };
    }
  }
  return null;
}

function findWordOutsideQuotes(text: string, word: string): number | null {
  let quote: string | null = null;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i]!;
    if (quote !== null) {
      if (ch === quote) quote = null;
      continue;
    }
    if (ch === "'" || ch === '"') {
      quote = ch;
      continue;
    }
    if (
      text.startsWith(word, i) &&
      !/[A-Za-z0-9_]/.test(text[i - 1] ?? " ") &&
      !/[A-Za-z0-9_]/.test(text[i + word.length] ?? " ")
    ) {
      return i;
    }
  }
  return null;
}

function hasPipeOutsideQuotes(text: string): boolean {
  let quote: string | null = null;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i]!;
    if (quote !== null) {
      if (ch === quote) quote = null;
      continue;
    }
    if (ch === "'" || ch === '"') {
      quote = ch;
      continue;
    }
    if (ch === "|") return true;
  }
  return false;
}

export function validateTemplate(
  source: string,
  shop: Shop,
  extraImageNames: string[] = [],
): ValidationResult {
  const filteredLoop = findFilteredLoopTag(source);
  if (filteredLoop !== null) {
    const { tag, kind } = filteredLoop;
    const isFor = kind === "for";
    const assignExample = "{% assign items = order.lineItems | sort: 'sku' %}";
    const loopExample = isFor
      ? "{% for item in items %}"
      : "{% tablerow item in items %}";
    return {
      ok: false,
      error: `Filters inside a ${kind} tag are ignored by this Liquid engine, so "${tag}" does not sort. Assign the filtered list first, e.g. ${assignExample}, then loop over it: ${loopExample}.`,
    };
  }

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
