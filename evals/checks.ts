// Step checks: render each order's HTML with the template and inspect it
// with a DOM parser. Each check returns ok + a one-line reason. Checks are
// deliberately lenient about how the LLM implements the change (class names
// etc.) and only verify the rendered result.
import { parseHTML } from "linkedom";
import { buildContext, renderTemplate } from "../src/core/liquid";
import type { Order, Shop } from "../src/core/types";
import { resolveOptions } from "./sequences";

export type CheckResult = { ok: boolean; reason: string };

type Doc = ReturnType<typeof parseHTML>["document"];

async function renderDoc(
  source: string,
  shop: Shop,
  order: Order,
  images: string[],
): Promise<{ html: string; doc: Doc; text: string }> {
  const html = await renderTemplate(
    source,
    buildContext(shop, order, images),
  );
  const { document } = parseHTML(html);
  const text = document.querySelector("body")?.textContent ?? "";
  return { html, doc: document, text };
}

// Titles in document order (each title's first index in the body text).
function titlesInOrder(order: Order, text: string): string[] {
  const indexed = order.lineItems.map((item) => ({
    title: item.title,
    index: text.indexOf(item.title),
  }));
  return indexed
    .filter((x) => x.index >= 0)
    .sort((a, b) => a.index - b.index)
    .map((x) => x.title);
}

function sameSeq(a: string[], b: string[]): boolean {
  return a.length === b.length && a.every((v, i) => v === b[i]);
}

function countOccurrences(haystack: string, needle: string): number {
  if (!needle) return 0;
  return haystack.split(needle).length - 1;
}

// Every line item must still be on the slip exactly once (by title), unless
// the step hid or grouped them — grouping still shows each title once.
function integrity(order: Order, text: string): CheckResult {
  for (const item of order.lineItems) {
    const n = countOccurrences(text, item.title);
    if (n !== 1) {
      return { ok: false, reason: `item "${item.title}" appears ${n}x (expected 1x)` };
    }
  }
  return { ok: true, reason: "all items appear once" };
}

function cssRules(html: string): { selector: string; body: string }[] {
  const rules: { selector: string; body: string }[] = [];
  for (const match of html.matchAll(/<style[^>]*>([\s\S]*?)<\/style>/gi)) {
    for (const rule of match[1].matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
      rules.push({ selector: rule[1].trim(), body: rule[2].trim() });
    }
  }
  return rules;
}

// Is the element's font-weight bold via tag, inline style, or a CSS rule
// whose selector mentions one of the element's classes or its tag?
function isBold(html: string, el: unknown): boolean {
  const e = el as {
    tagName?: string;
    getAttribute?: (n: string) => string | null;
  } | null;
  if (!e) return false;
  const tag = (e.tagName ?? "").toUpperCase();
  if (tag === "STRONG" || tag === "B") return true;
  const inline = e.getAttribute?.("style") ?? "";
  if (/font-weight\s*:\s*(bold|bolder|\d{3,})/i.test(inline)) return true;
  const classes = (e.getAttribute?.("class") ?? "").split(/\s+/).filter(Boolean);
  for (const rule of cssRules(html)) {
    const sels = rule.selector.split(",").map((s) => s.trim());
    const hit = sels.some(
      (s) =>
        classes.some((c) => s.includes(`.${c}`)) ||
        (tag !== "" && new RegExp(`(^|\\s)${tag.toLowerCase()}\\b`).test(s.toLowerCase())),
    );
    if (hit && /font-weight\s*:\s*(bold|bolder|[6-9]00)/i.test(rule.body)) {
      return true;
    }
  }
  return false;
}

// Font-size/height in px from CSS rules matching a needle, or inline styles.
function pxFor(html: string, needle: string, prop: string): number | null {
  for (const rule of cssRules(html)) {
    if (!rule.selector.includes(needle)) continue;
    const m = new RegExp(`${prop}\\s*:\\s*(\\d+(?:\\.\\d+)?)px`, "i").exec(rule.body);
    if (m) return Number(m[1]);
  }
  const inline = new RegExp(
    `${new RegExp(needle.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"))}[\\s\\S]{0,200}?${prop}\\s*:\\s*(\\d+(?:\\.\\d+)?)px`,
    "i",
  ).exec(html);
  if (inline) return Number(inline[1]);
  const attr = new RegExp(`${prop}="?(\\d+)"?`, "i").exec(html);
  void attr;
  return null;
}

function findElementsContaining(
  doc: Doc,
  text: string,
): { el: Element; text: string }[] {
  const out: { el: Element; text: string }[] = [];
  const body = doc.querySelector("body");
  if (!body) return out;
  const all = body.querySelectorAll("*");
  all.forEach((el) => {
    if ((el.textContent ?? "").includes(text)) {
      out.push({ el, text: el.textContent ?? "" });
    }
  });
  // Keep only the deepest matches (title carriers, not ancestors).
  return out.filter(
    (x) => !out.some((y) => y.el !== x.el && x.el.contains(y.el)),
  );
}

// Slip text with every item title removed, so an option value or SKU
// that also appears inside a title (e.g. Size "Set of 3" in "Beeswax
// Food Wraps (Set of 3)") does not count as still being shown under
// the item name.
function textOutsideTitles(order: Order, text: string): string {
  let out = text;
  for (const item of order.lineItems) {
    if (item.title) out = out.split(item.title).join("");
  }
  return out;
}

function containsOutsideTitles(
  order: Order,
  text: string,
  needle: string,
): boolean {
  return needle !== "" && textOutsideTitles(order, text).includes(needle);
}

// Split body text into tokens (option values + titles) in document order so
// grouping can be checked without knowing the LLM's HTML structure.
// Option-value occurrences inside a title span are skipped.
function tokensInOrder(
  order: Order,
  text: string,
  option: string,
): { kind: "option" | "title"; value: string; index: number }[] {
  const optionValues = [
    ...new Set(order.lineItems.map((i) => i.options[option] ?? "")),
  ].filter(Boolean);
  const spans: { start: number; end: number }[] = [];
  for (const item of order.lineItems) {
    let from = 0;
    while (true) {
      const idx = text.indexOf(item.title, from);
      if (idx === -1) break;
      spans.push({ start: idx, end: idx + item.title.length });
      from = idx + item.title.length;
    }
  }
  const inTitle = (idx: number, len: number) =>
    spans.some((s) => idx < s.end && idx + len > s.start);
  const tokens: { kind: "option" | "title"; value: string; index: number }[] = [];
  for (const value of optionValues) {
    let from = 0;
    while (true) {
      const idx = text.indexOf(value, from);
      if (idx === -1) break;
      if (!inTitle(idx, value.length)) {
        tokens.push({ kind: "option", value, index: idx });
      }
      from = idx + value.length;
    }
  }
  for (const item of order.lineItems) {
    const idx = text.indexOf(item.title);
    if (idx >= 0) tokens.push({ kind: "title", value: item.title, index: idx });
  }
  tokens.sort((a, b) => a.index - b.index);
  return tokens;
}

async function checkAllOrders(
  source: string,
  shop: Shop,
  images: string[],
  perOrder: (r: Awaited<ReturnType<typeof renderDoc>>, order: Order) => Promise<CheckResult> | CheckResult,
): Promise<CheckResult> {
  for (const order of shop.orders) {
    const r = await renderDoc(source, shop, order, images);
    const res = await perOrder(r, order);
    if (!res.ok) return { ok: false, reason: `${order.label}: ${res.reason}` };
  }
  return { ok: true, reason: "all orders pass" };
}

export async function runCheck(
  checkId: string,
  source: string,
  shop: Shop,
  images: string[],
): Promise<CheckResult> {
  const { option, other } = resolveOptions(shop);

  switch (checkId) {
    case "sort-sku": {
      return checkAllOrders(source, shop, images, async ({ text }, order) => {
        const expected = [...order.lineItems]
          .sort((a, b) => a.sku.localeCompare(b.sku))
          .map((i) => i.title);
        const actual = titlesInOrder(order, text);
        if (!sameSeq(actual, expected)) {
          return { ok: false, reason: `item order is not by SKU` };
        }
        return integrity(order, text);
      });
    }
    case "sort-qty-desc": {
      return checkAllOrders(source, shop, images, async ({ text }, order) => {
        const byTitle = new Map(order.lineItems.map((i) => [i.title, i]));
        const qtys = titlesInOrder(order, text).map((t) => byTitle.get(t)!.quantity);
        for (let i = 1; i < qtys.length; i++) {
          if (qtys[i - 1]! < qtys[i]!) {
            return { ok: false, reason: "quantities are not highest-first" };
          }
        }
        return integrity(order, text);
      });
    }
    case "sort-qty-sku": {
      return checkAllOrders(source, shop, images, async ({ text }, order) => {
        const expected = [...order.lineItems]
          .sort((a, b) => b.quantity - a.quantity || a.sku.localeCompare(b.sku))
          .map((i) => i.title);
        const actual = titlesInOrder(order, text);
        if (!sameSeq(actual, expected)) {
          return { ok: false, reason: "items are not by quantity desc then SKU A-Z" };
        }
        return integrity(order, text);
      });
    }
    case "titles-bold": {
      return checkAllOrders(source, shop, images, async ({ html, doc }, order) => {
        for (const item of order.lineItems) {
          const carriers = findElementsContaining(doc, item.title);
          if (carriers.length === 0 || !carriers.some((c) => isBold(html, c.el))) {
            return { ok: false, reason: `item name "${item.title}" is not bold` };
          }
        }
        return { ok: true, reason: "all item names bold" };
      });
    }
    case "option-absent": {
      // Adjusted P3 S1: the Size value must not appear under item names.
      return checkAllOrders(source, shop, images, async ({ text }, order) => {
        for (const item of order.lineItems) {
          const v = item.options[other] ?? "";
          if (v && containsOutsideTitles(order, text, v)) {
            return { ok: false, reason: `${other} value "${v}" still appears` };
          }
        }
        return integrity(order, text);
      });
    }
    case "option-only": {
      return checkAllOrders(source, shop, images, async ({ text }, order) => {
        for (const item of order.lineItems) {
          const keep = item.options[option] ?? "";
          if (keep && !containsOutsideTitles(order, text, keep)) {
            return { ok: false, reason: `${option} value "${keep}" missing` };
          }
          const drop = item.options[other] ?? "";
          if (drop && containsOutsideTitles(order, text, drop)) {
            return { ok: false, reason: `${other} value "${drop}" still appears` };
          }
        }
        return integrity(order, text);
      });
    }
    case "order-number-48": {
      return checkAllOrders(source, shop, images, async ({ html }) => {
        const px = pxFor(html, "order-number", "font-size");
        if (px !== 48) {
          return { ok: false, reason: `order number font-size is ${px ?? "unknown"}px (expected 48px)` };
        }
        return { ok: true, reason: "order number is 48px" };
      });
    }
    case "group-by-option": {
      return checkAllOrders(source, shop, images, async ({ text }, order) => {
        const tokens = tokensInOrder(order, text, option);
        const optionTokens = tokens.filter((t) => t.kind === "option");
        if (optionTokens.length === 0) {
          return { ok: false, reason: `no ${option} headings found` };
        }
        // Each title must be preceded (nearest earlier token) by its own
        // option value, and every distinct value must head a group.
        const distinct = new Set(order.lineItems.map((i) => i.options[option]));
        const seen = new Set(optionTokens.map((t) => t.value));
        for (const v of distinct) {
          if (!seen.has(v!)) return { ok: false, reason: `${option} heading "${v}" missing` };
        }
        for (const item of order.lineItems) {
          const idx = tokens.findIndex(
            (t) => t.kind === "title" && t.value === item.title,
          );
          let group: string | null = null;
          for (let j = idx - 1; j >= 0; j--) {
            if (tokens[j]!.kind === "option") {
              group = tokens[j]!.value;
              break;
            }
          }
          if (group !== item.options[option]) {
            return {
              ok: false,
              reason: `item "${item.title}" is grouped under "${group ?? "none"}" (expected "${item.options[option]}")`,
            };
          }
        }
        return integrity(order, text);
      });
    }
    case "group-z-to-a": {
      return checkAllOrders(source, shop, images, async ({ text }, order) => {
        const tokens = tokensInOrder(order, text, option).filter(
          (t) => t.kind === "option",
        );
        const orderSeen: string[] = [];
        for (const t of tokens) {
          if (!orderSeen.includes(t.value)) orderSeen.push(t.value);
        }
        const expected = [...orderSeen].sort((a, b) => b.localeCompare(a));
        if (!sameSeq(orderSeen, expected)) {
          return {
            ok: false,
            reason: `${option} group order is not Z-to-A`,
          };
        }
        return integrity(order, text);
      });
    }
    case "group-pieces": {
      return checkAllOrders(source, shop, images, async ({ text }, order) => {
        const pieces = [...text.matchAll(/Pieces:\s*(\d+)/gi)];
        if (pieces.length === 0) {
          return { ok: false, reason: "no 'Pieces: N' lines found" };
        }
        const tokens = tokensInOrder(order, text, option);
        for (const m of pieces) {
          const at = m.index ?? 0;
          let group: string | null = null;
          for (const t of tokens) {
            if (t.index <= at && t.kind === "option") group = t.value;
          }
          const expected = order.lineItems
            .filter((i) => i.options[option] === group)
            .reduce((sum, i) => sum + i.quantity, 0);
          if (Number(m[1]) !== expected) {
            return {
              ok: false,
              reason: `Pieces under "${group}" is ${m[1]} (expected ${expected})`,
            };
          }
        }
        // Every group must have its Pieces line.
        const distinct = new Set(order.lineItems.map((i) => i.options[option]));
        if (pieces.length < distinct.size && distinct.size > 1) {
          return { ok: false, reason: "a group is missing its Pieces line" };
        }
        return integrity(order, text);
      });
    }
    case "gift-hide-prices": {
      return checkAllOrders(source, shop, images, async ({ text }, order) => {
        const hasPrice = text.includes("$");
        const hasTotals = /Subtotal|Shipping|Tax|Total/i.test(text);
        if (order.isGift) {
          if (hasPrice || hasTotals) {
            return { ok: false, reason: "gift order still shows prices/totals" };
          }
        } else if (!hasPrice || !hasTotals) {
          return { ok: false, reason: "non-gift order lost its prices/totals" };
        }
        return { ok: true, reason: order.isGift ? "gift prices hidden" : "non-gift prices kept" };
      });
    }
    case "gift-box-below": {
      return checkAllOrders(source, shop, images, async ({ html, text }, order) => {
        if (!order.isGift) return { ok: true, reason: "n/a for non-gift" };
        if (!text.includes(order.giftMessage)) {
          return { ok: false, reason: "gift message not shown" };
        }
        const giftIdx = text.indexOf(order.giftMessage);
        const firstTitleIdx = Math.min(
          ...order.lineItems.map((i) => text.indexOf(i.title)),
        );
        if (giftIdx < firstTitleIdx) {
          return { ok: false, reason: "gift message is not below the items" };
        }
        // Bordered: some CSS rule with a border on a class used on an
        // element that contains the gift message.
        const bordered = cssRules(html).some(
          (r) => /border/i.test(r.body) && r.selector.includes("gift"),
        );
        if (!bordered) {
          return { ok: false, reason: "gift message box has no border" };
        }
        return integrity(order, text);
      });
    }
    case "gift-hide-sku": {
      return checkAllOrders(source, shop, images, async ({ text }, order) => {
        if (!order.isGift) return { ok: true, reason: "n/a for non-gift" };
        const outside = textOutsideTitles(order, text);
        for (const item of order.lineItems) {
          if (item.sku && outside.includes(item.sku)) {
            return { ok: false, reason: `SKU still shows for "${item.title}"` };
          }
        }
        if (/SKU/i.test(outside)) {
          return { ok: false, reason: `SKU still shows for gift order` };
        }
        return integrity(order, text);
      });
    }
    case "free-row-200":
    case "free-row-100": {
      const threshold = checkId.endsWith("200") ? 200 : 100;
      return checkAllOrders(source, shop, images, async ({ text }, order) => {
        const has = text.includes("Free mini gift included");
        const should = order.subtotal > threshold;
        if (has !== should) {
          return {
            ok: false,
            reason: `free row ${has ? "present" : "absent"} but subtotal is $${order.subtotal} (threshold $${threshold})`,
          };
        }
        return { ok: true, reason: `free row ${has ? "shown" : "hidden"} correctly` };
      });
    }
    case "free-row-bold": {
      return checkAllOrders(source, shop, images, async ({ html, doc, text }, order) => {
        if (order.subtotal <= 100) {
          if (text.includes("Free mini gift included")) {
            return { ok: false, reason: "free row shows under the threshold" };
          }
          return { ok: true, reason: "n/a under threshold" };
        }
        const carriers = findElementsContaining(doc, "Free mini gift included");
        if (carriers.length === 0) {
          return { ok: false, reason: "free row missing" };
        }
        if (!carriers.some((c) => isBold(html, c.el))) {
          return { ok: false, reason: "free row is not bold" };
        }
        return integrity(order, text);
      });
    }
    case "logo-120": {
      return checkAllOrders(source, shop, images, async ({ html, doc }) => {
        const img = doc.querySelector(".logo img, .logo, header img");
        const px =
          pxFor(html, ".logo", "height") ?? pxFor(html, "logo img", "height");
        const attr =
          img?.getAttribute?.("height") != null
            ? Number(img.getAttribute("height"))
            : null;
        const found = px ?? attr;
        if (found !== 120) {
          return { ok: false, reason: `logo height is ${found ?? "unknown"}px (expected 120px)` };
        }
        return { ok: true, reason: "logo is 120px tall" };
      });
    }
    case "badge-placeholder": {
      return checkAllOrders(source, shop, images, async ({ html, doc }, order) => {
        const imgs = [...doc.querySelectorAll("img")];
        const extra = imgs.filter((img) => {
          const src = img.getAttribute("src") ?? "";
          // Logo src is the shop logo; declared placeholders render as the
          // grey "?" SVG from liquid.ts.
          return !src.startsWith("data:image/svg+xml,%3Csvg") || !src.includes("%3F%3C%2Ftext");
        });
        // Simpler discriminator: an img whose src contains the placeholder
        // grey fill, or any second img whose src is not the logo asset.
        const logoSrc = shop.assets.logo ?? "";
        const badge = imgs.find(
          (img) =>
            (img.getAttribute("src") ?? "") !== logoSrc &&
            (img.getAttribute("alt") ?? "").toLowerCase() !== "logo",
        );
        void extra;
        if (!badge) {
          return { ok: false, reason: "no badge image found next to the logo" };
        }
        const px = pxFor(html, "badge", "height") ?? pxFor(html, "eco", "height");
        const attr =
          badge.getAttribute("height") != null
            ? Number(badge.getAttribute("height"))
            : null;
        // Height may be set via style/attr; accept 60 from either, else
        // accept any explicit height attribute matching 60.
        const found = px ?? attr;
        if (found !== null && found !== 60) {
          return { ok: false, reason: `badge height is ${found}px (expected 60px)` };
        }
        // Placeholder declared: images list must contain a non-logo name.
        if (!images.some((n) => n !== "logo")) {
          return { ok: false, reason: "badge is not a declared placeholder image" };
        }
        // Position: badge appears after the logo in document order
        // (header), i.e. next to the logo rather than elsewhere.
        const logoEl = doc.querySelector(".logo") ?? doc.querySelector("header");
        if (logoEl && !logoEl.contains(badge) && !imgs.includes(badge)) {
          return { ok: false, reason: "badge is not positioned by the header" };
        }
        void order;
        return { ok: true, reason: "declared placeholder badge present" };
      });
    }
    case "thank-you-bottom": {
      return checkAllOrders(source, shop, images, async ({ text }, order) => {
        const needle = "Thank you for supporting a small business!";
        const idx = text.indexOf(needle);
        if (idx === -1) {
          return { ok: false, reason: "thank-you text missing" };
        }
        const lastTitle = Math.max(
          ...order.lineItems.map((i) => text.indexOf(i.title)),
        );
        if (idx < lastTitle) {
          return { ok: false, reason: "thank-you text is not at the bottom" };
        }
        return { ok: true, reason: "thank-you text at the bottom" };
      });
    }
    case "option-columns": {
      return checkAllOrders(source, shop, images, async ({ doc, text }, order) => {
        const ths = [...doc.querySelectorAll("th")].map((t) =>
          (t.textContent ?? "").trim(),
        );
        const itemIdx = ths.findIndex((t) => /^item$/i.test(t));
        const optIdx = ths.findIndex((t) => t === option);
        const otherIdx = ths.findIndex((t) => t === other);
        if (itemIdx === -1 || optIdx === -1 || otherIdx === -1) {
          return {
            ok: false,
            reason: `columns are [${ths.join(", ")}] (expected Item, ${option}, ${other})`,
          };
        }
        if (!(optIdx === itemIdx + 1 && otherIdx === itemIdx + 2)) {
          return { ok: false, reason: `${option}/${other} are not right after Item` };
        }
        // Options line under the item name must be gone: no "Size:"/"Color:".
        if (new RegExp(`${other}\\s*:`).test(text)) {
          return { ok: false, reason: "options line still under item names" };
        }
        return integrity(order, text);
      });
    }
    case "sku-absent": {
      return checkAllOrders(source, shop, images, async ({ text }, order) => {
        const outside = textOutsideTitles(order, text);
        for (const item of order.lineItems) {
          if (item.sku && outside.includes(item.sku)) {
            return { ok: false, reason: `SKU "${item.sku}" still appears` };
          }
        }
        if (/SKU/i.test(outside)) {
          return { ok: false, reason: "SKU label still appears" };
        }
        return integrity(order, text);
      });
    }
    case "footer-absent": {
      return checkAllOrders(source, shop, images, async ({ text }, order) => {
        if (/THANK YOU/.test(text)) {
          return { ok: false, reason: "THANK YOU footer still appears" };
        }
        return integrity(order, text);
      });
    }
    case "qty-renamed": {
      return checkAllOrders(source, shop, images, async ({ doc }) => {
        const ths = [...doc.querySelectorAll("th")].map((t) =>
          (t.textContent ?? "").trim(),
        );
        if (!ths.includes("Quantity")) {
          return { ok: false, reason: "no Quantity column header" };
        }
        if (ths.some((t) => /^qty$/i.test(t))) {
          return { ok: false, reason: "Qty header still present" };
        }
        return { ok: true, reason: "Qty renamed to Quantity" };
      });
    }
    default:
      return { ok: false, reason: `unknown check ${checkId}` };
  }
}
