import { DurableObject } from "cloudflare:workers";
import { getShop } from "../src/core/data/shop";
import { createEmberCaller } from "../src/core/ember";
import { runEditTurn, runReferenceTurn, runVisualCheckTurn, type ChainInfo } from "../src/core/turn";
import type { Template } from "../src/core/types";

type Env = {
  ASSETS: Fetcher;
  BUDGET: DurableObjectNamespace<BudgetDO>;
  LIVE_MODE?: string;
  EMBER_BASE_URL?: string;
  EMBER_API_KEY?: string;
  ACCESS_CODE?: string;
};

const BUDGET_CAP_USD = 0.5;
const BUDGET_DO_NAME = "global";

export class BudgetDO extends DurableObject<Env> {
  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env);
    this.migrate();
  }

  private migrate(): void {
    const sql = this.ctx.storage.sql;
    sql.exec(
      "CREATE TABLE IF NOT EXISTS migrations (id INTEGER PRIMARY KEY);",
    );
    const applied = [
      ...sql.exec("SELECT id FROM migrations WHERE id = 1"),
    ];
    if (applied.length > 0) return;
    sql.exec(
      "CREATE TABLE IF NOT EXISTS budget_state (" +
        "id INTEGER PRIMARY KEY, " +
        "spent REAL NOT NULL DEFAULT 0, " +
        "reserved REAL NOT NULL DEFAULT 0);",
    );
    sql.exec(
      "CREATE TABLE IF NOT EXISTS reservations (" +
        "id TEXT PRIMARY KEY, " +
        "amount REAL NOT NULL);",
    );
    sql.exec(
      "INSERT OR IGNORE INTO budget_state (id, spent, reserved) VALUES (1, 0, 0);",
    );
    sql.exec("INSERT OR IGNORE INTO migrations (id) VALUES (1);");
  }

  private readState(): { spent: number; reserved: number } {
    const rows = [
      ...this.ctx.storage.sql.exec(
        "SELECT spent, reserved FROM budget_state WHERE id = 1",
      ),
    ];
    const row = rows[0] as unknown as
      | { spent: number; reserved: number }
      | undefined;
    return row ? { spent: row.spent, reserved: row.reserved } : { spent: 0, reserved: 0 };
  }

  async reserve(amountUsd: number): Promise<string | null> {
    if (!(amountUsd >= 0)) return null;
    const { spent, reserved } = this.readState();
    if (spent + reserved + amountUsd > BUDGET_CAP_USD) return null;
    const id = crypto.randomUUID();
    this.ctx.storage.sql.exec(
      "UPDATE budget_state SET reserved = reserved + ? WHERE id = 1",
      amountUsd,
    );
    this.ctx.storage.sql.exec(
      "INSERT INTO reservations (id, amount) VALUES (?, ?)",
      id,
      amountUsd,
    );
    return id;
  }

  async settle(reservationId: string, actualUsd: number): Promise<void> {
    const rows = [
      ...this.ctx.storage.sql.exec(
        "SELECT amount FROM reservations WHERE id = ?",
        reservationId,
      ),
    ];
    const row = rows[0] as unknown as { amount: number } | undefined;
    if (!row) return;
    this.ctx.storage.sql.exec(
      "DELETE FROM reservations WHERE id = ?",
      reservationId,
    );
    this.ctx.storage.sql.exec(
      "UPDATE budget_state SET spent = spent + ?, reserved = reserved - ? WHERE id = 1",
      actualUsd,
      row.amount,
    );
  }

  async remainingUsd(): Promise<number> {
    const { spent, reserved } = this.readState();
    return Math.max(0, BUDGET_CAP_USD - spent - reserved);
  }
}

function budgetStub(env: Env): DurableObjectStub<BudgetDO> {
  return env.BUDGET.get(env.BUDGET.idFromName(BUDGET_DO_NAME));
}

function isLive(env: Env): boolean {
  return (
    env.LIVE_MODE === "on" &&
    typeof env.EMBER_BASE_URL === "string" &&
    env.EMBER_BASE_URL !== "" &&
    typeof env.EMBER_API_KEY === "string" &&
    env.EMBER_API_KEY !== ""
  );
}

type EditRequestBody = {
  template: Template;
  request: string;
  tryAgain: boolean;
  images: string[];
  chain: ChainInfo | null;
  shopId: string;
};

function parseChain(value: unknown): ChainInfo | null {
  if (!value || typeof value !== "object") return null;
  const root = value as Record<string, unknown>;
  if (typeof root.responseId !== "string" || root.responseId === "") return null;
  return {
    responseId: root.responseId,
    callId: typeof root.callId === "string" ? root.callId : "",
    tool: typeof root.tool === "string" ? root.tool : "",
    storedBytes: typeof root.storedBytes === "number" ? root.storedBytes : 0,
  };
}

function parseEditBody(body: unknown): EditRequestBody | null {
  if (!body || typeof body !== "object") return null;
  const root = body as Record<string, unknown>;
  const template = root.template as Record<string, unknown> | undefined;
  if (
    !template ||
    typeof template.source !== "string" ||
    (template.paper !== "letter" && template.paper !== "4x6") ||
    typeof root.request !== "string" ||
    root.request === ""
  ) {
    return null;
  }
  const images = Array.isArray(root.images)
    ? (root.images as unknown[]).filter((i): i is string => typeof i === "string")
    : [];
  return {
    template: {
      id: typeof template.id === "string" ? template.id : "working",
      name: typeof template.name === "string" ? template.name : "Working",
      builtIn: template.builtIn === true,
      paper: template.paper as "letter" | "4x6",
      source: template.source,
    },
    request: root.request,
    tryAgain: root.tryAgain === true,
    images,
    chain: parseChain(root.chain),
    shopId: typeof root.shopId === "string" ? root.shopId : "",
  };
}

type ReferenceRequestBody = {
  image: string;
  paper: "letter" | "4x6";
  message: string;
  tryAgain: boolean;
  shopId: string;
};

const MAX_REFERENCE_MESSAGE_LENGTH = 1000;

function parseReferenceBody(body: unknown): ReferenceRequestBody | null {
  if (!body || typeof body !== "object") return null;
  const root = body as Record<string, unknown>;
  if (
    typeof root.image !== "string" ||
    (root.paper !== "letter" && root.paper !== "4x6")
  ) {
    return null;
  }
  const message = typeof root.message === "string" ? root.message : "";
  return {
    image: root.image,
    paper: root.paper as "letter" | "4x6",
    message,
    tryAgain: root.tryAgain === true,
    shopId: typeof root.shopId === "string" ? root.shopId : "",
  };
}

type VisualCheckRequestBody = {
  source: string;
  paper: "letter" | "4x6";
  images: string[];
  referenceImage: string;
  renderImage: string;
  message: string;
  shopId: string;
};

function parseVisualCheckBody(body: unknown): VisualCheckRequestBody | null {
  if (!body || typeof body !== "object") return null;
  const root = body as Record<string, unknown>;
  if (
    typeof root.source !== "string" ||
    root.source === "" ||
    (root.paper !== "letter" && root.paper !== "4x6") ||
    typeof root.referenceImage !== "string" ||
    typeof root.renderImage !== "string"
  ) {
    return null;
  }
  const images = Array.isArray(root.images)
    ? (root.images as unknown[]).filter((i): i is string => typeof i === "string")
    : [];
  const message = typeof root.message === "string" ? root.message : "";
  return {
    source: root.source,
    paper: root.paper as "letter" | "4x6",
    images,
    referenceImage: root.referenceImage,
    renderImage: root.renderImage,
    message,
    shopId: typeof root.shopId === "string" ? root.shopId : "",
  };
}

function isImageDataUrl(value: string): boolean {
  const lower = value.toLowerCase();
  return (
    lower.startsWith("data:image/jpeg;base64,") ||
    lower.startsWith("data:image/png;base64,")
  );
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url);

    if (url.pathname === "/api/status" && request.method === "GET") {
      const remainingUsd = await budgetStub(env).remainingUsd();
      return Response.json({
        live: isLive(env) && remainingUsd > 0,
        remainingUsd,
      });
    }

    if (url.pathname === "/api/edit" && request.method === "POST") {
      const code = request.headers.get("X-Access-Code");
      if (!env.ACCESS_CODE || !code || code !== env.ACCESS_CODE) {
        return Response.json(
          {
            error:
              "That access code doesn't look right. Check it and try again.",
          },
          { status: 401 },
        );
      }

      const stub = budgetStub(env);
      const remainingUsd = await stub.remainingUsd();
      if (!isLive(env)) {
        return Response.json(
          { error: "Flint is offline right now. Try again later." },
          { status: 503 },
        );
      }
      if (remainingUsd <= 0) {
        return Response.json(
          { error: "Flint has used up its budget for this demo." },
          { status: 503 },
        );
      }

      const body: unknown = await request.json().catch(() => null);
      const parsed = parseEditBody(body);
      if (!parsed) {
        return Response.json(
          { error: "That request was missing the template or request text." },
          { status: 400 },
        );
      }
      const selectedShop = getShop(parsed.shopId);
      if (!selectedShop) {
        return Response.json({ error: "Unknown shop." }, { status: 400 });
      }

      const caller = createEmberCaller(env.EMBER_BASE_URL!, env.EMBER_API_KEY!);
      const budget = {
        reserve: (usd: number) => stub.reserve(usd),
        settle: (id: string, usd: number) => stub.settle(id, usd),
      };
      const result = await runEditTurn({
        template: parsed.template,
        shop: selectedShop,
        request: parsed.request,
        tryAgain: parsed.tryAgain,
        images: parsed.images,
        chain: parsed.chain,
        caller,
        budget,
        logError: (error) => console.error(error),
      });
      return Response.json(result);
    }

    if (url.pathname === "/api/reference" && request.method === "POST") {
      const code = request.headers.get("X-Access-Code");
      if (!env.ACCESS_CODE || !code || code !== env.ACCESS_CODE) {
        return Response.json(
          {
            error:
              "That access code doesn't look right. Check it and try again.",
          },
          { status: 401 },
        );
      }

      const stub = budgetStub(env);
      const remainingUsd = await stub.remainingUsd();
      if (!isLive(env)) {
        return Response.json(
          { error: "Flint is offline right now. Try again later." },
          { status: 503 },
        );
      }
      if (remainingUsd <= 0) {
        return Response.json(
          { error: "Flint has used up its budget for this demo." },
          { status: 503 },
        );
      }

      const rawBody = await request.text().catch(() => "");
      if (rawBody.length > 4 * 1024 * 1024) {
        return Response.json(
          { error: "That image is too large. Try a smaller picture." },
          { status: 400 },
        );
      }
      let jsonBody: unknown = null;
      try {
        jsonBody = rawBody ? JSON.parse(rawBody) : null;
      } catch {
        jsonBody = null;
      }
      const parsed = parseReferenceBody(jsonBody);
      const selectedShop = parsed ? getShop(parsed.shopId) : undefined;
      if (parsed && !selectedShop) {
        return Response.json({ error: "Unknown shop." }, { status: 400 });
      }
      if (parsed && parsed.message.length > MAX_REFERENCE_MESSAGE_LENGTH) {
        return Response.json(
          { error: "That message is a bit too long. Keep it under 1000 characters." },
          { status: 400 },
        );
      }
      if (!parsed || !isImageDataUrl(parsed.image)) {
        return Response.json(
          { error: "That image doesn't look right. Try a JPEG or PNG photo of a packing slip." },
          { status: 400 },
        );
      }

      const caller = createEmberCaller(env.EMBER_BASE_URL!, env.EMBER_API_KEY!);
      const budget = {
        reserve: (usd: number) => stub.reserve(usd),
        settle: (id: string, usd: number) => stub.settle(id, usd),
      };
      const result = await runReferenceTurn({
        shop: selectedShop!,
        image: parsed.image,
        paper: parsed.paper,
        message: parsed.message,
        tryAgain: parsed.tryAgain,
        caller,
        budget,
        logError: (error) => console.error(error),
      });
      return Response.json(result);
    }

    if (url.pathname === "/api/visual-check" && request.method === "POST") {
      const code = request.headers.get("X-Access-Code");
      if (!env.ACCESS_CODE || !code || code !== env.ACCESS_CODE) {
        return Response.json(
          {
            error:
              "That access code doesn't look right. Check it and try again.",
          },
          { status: 401 },
        );
      }

      const stub = budgetStub(env);
      const remainingUsd = await stub.remainingUsd();
      if (!isLive(env)) {
        return Response.json(
          { error: "Flint is offline right now. Try again later." },
          { status: 503 },
        );
      }
      if (remainingUsd <= 0) {
        return Response.json(
          { error: "Flint has used up its budget for this demo." },
          { status: 503 },
        );
      }

      const rawBody = await request.text().catch(() => "");
      if (rawBody.length > 8 * 1024 * 1024) {
        return Response.json(
          { error: "That request is too large. Try again." },
          { status: 400 },
        );
      }
      let jsonBody: unknown = null;
      try {
        jsonBody = rawBody ? JSON.parse(rawBody) : null;
      } catch {
        jsonBody = null;
      }
      const parsed = parseVisualCheckBody(jsonBody);
      if (!parsed) {
        return Response.json(
          { error: "That request was missing the template or images." },
          { status: 400 },
        );
      }
      const selectedShop = getShop(parsed.shopId);
      if (!selectedShop) {
        return Response.json({ error: "Unknown shop." }, { status: 400 });
      }
      if (
        parsed.message.length > MAX_REFERENCE_MESSAGE_LENGTH ||
        !isImageDataUrl(parsed.referenceImage) ||
        !isImageDataUrl(parsed.renderImage)
      ) {
        return Response.json(
          { error: "That request was missing the template or images." },
          { status: 400 },
        );
      }

      const caller = createEmberCaller(env.EMBER_BASE_URL!, env.EMBER_API_KEY!);
      const budget = {
        reserve: (usd: number) => stub.reserve(usd),
        settle: (id: string, usd: number) => stub.settle(id, usd),
      };
      const result = await runVisualCheckTurn({
        source: parsed.source,
        paper: parsed.paper,
        images: parsed.images,
        referenceImage: parsed.referenceImage,
        renderImage: parsed.renderImage,
        message: parsed.message,
        shop: selectedShop,
        caller,
        budget,
        logError: (error) => console.error(error),
      });
      return Response.json(result);
    }

    return env.ASSETS.fetch(request);
  },
} satisfies ExportedHandler<Env>;
