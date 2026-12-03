// Shared helpers for the eval harness: env loading, cost accounting,
// the shared $1 spend budget, and calls.jsonl logging. Never logs the API key.
import { appendFileSync, existsSync, mkdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { costForUsage, type EmberCaller } from "../src/core/ember";

export type EnvConfig = { apiKey: string; baseUrl: string };

export function loadEnv(root: string): EnvConfig {
  const path = join(root, ".env");
  const values: Record<string, string> = {};
  if (existsSync(path)) {
    for (const line of readFileSync(path, "utf8").split(/\r?\n/)) {
      const trimmed = line.trim();
      if (!trimmed || trimmed.startsWith("#")) continue;
      const eq = trimmed.indexOf("=");
      if (eq === -1) continue;
      const key = trimmed.slice(0, eq).trim();
      let value = trimmed.slice(eq + 1).trim();
      if (
        (value.startsWith('"') && value.endsWith('"')) ||
        (value.startsWith("'") && value.endsWith("'"))
      ) {
        value = value.slice(1, -1);
      }
      values[key] = value;
    }
  }
  const apiKey = values.EMBER_API_KEY ?? "";
  const baseUrl = values.EMBER_BASE_URL ?? "";
  if (!apiKey || !baseUrl) {
    throw new Error(
      "Missing EMBER_API_KEY or EMBER_BASE_URL in .env (repo root).",
    );
  }
  return { apiKey, baseUrl };
}

// Map from a full image data URL to the input file it came from, so logged
// requests can name the file instead of embedding megabytes of base64.
export type ImageRegistry = Map<string, { file: string; bytes: number }>;

export function sanitizeForLog(
  value: unknown,
  registry: ImageRegistry,
): unknown {
  if (typeof value === "string") {
    if (value.startsWith("data:image/")) {
      const hit = registry.get(value);
      if (hit) return { imageFile: hit.file, imageBytes: hit.bytes, dataUrl: "[stripped]" };
      return { dataUrl: "[stripped]", chars: value.length };
    }
    return value;
  }
  if (Array.isArray(value)) return value.map((v) => sanitizeForLog(v, registry));
  if (value && typeof value === "object") {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      out[k] = sanitizeForLog(v, registry);
    }
    return out;
  }
  return value;
}

export function imageToDataUrl(filePath: string): string {
  const buf = readFileSync(filePath);
  const lower = filePath.toLowerCase();
  const mime = lower.endsWith(".png")
    ? "image/png"
    : lower.endsWith(".webp")
      ? "image/webp"
      : lower.endsWith(".gif")
        ? "image/gif"
        : "image/jpeg";
  return `data:${mime};base64,${buf.toString("base64")}`;
}

// Shared $1.00 spend stop across all workers. runEditTurn/runReferenceTurn/
// runVisualCheckTurn call reserve(worstCaseCost) before each Ember call and
// settle with the actual cost after; if the reservation would push the
// running total past the cap they return an "out of budget" turn result,
// which the harness treats as "stop starting new work".
export class SharedBudget {
  spent = 0;
  private reserved = 0;
  private reservations = new Map<string, number>();
  private counter = 0;
  constructor(readonly cap: number) {}

  async reserve(usd: number): Promise<string | null> {
    if (!(usd >= 0)) return null;
    if (this.spent + this.reserved + usd > this.cap) return null;
    const id = `r${++this.counter}`;
    this.reserved += usd;
    this.reservations.set(id, usd);
    return id;
  }

  async settle(reservationId: string, actualUsd: number): Promise<void> {
    const amount = this.reservations.get(reservationId);
    if (amount === undefined) return;
    this.reservations.delete(reservationId);
    this.reserved -= amount;
    this.spent += actualUsd;
  }

  // True once actual spend reaches the cap; workers check before starting
  // a new run so in-flight sequences finish cleanly and nothing new starts.
  get exhausted(): boolean {
    return this.spent >= this.cap;
  }
}

export type CallRecord = Record<string, unknown>;

export class Logger {
  callCount = 0;
  totalCost = 0;
  totalInput = 0;
  totalCached = 0;
  totalOutput = 0;
  constructor(
    readonly dir: string,
    readonly registry: ImageRegistry,
    readonly base: EmberCaller,
  ) {
    mkdirSync(dir, { recursive: true });
  }

  appendJsonl(file: string, record: CallRecord): void {
    appendFileSync(join(this.dir, file), JSON.stringify(record) + "\n");
  }

  /**
   * Return a fresh wrapped caller for exactly one turn, with that turn's
   * context fixed in the closure and its own call counter. Callers create
   * one per turn (never share one across turns), so concurrent runs cannot
   * overwrite each other's context or attempt counts.
   */
  callerFor(context: CallRecord): {
    caller: EmberCaller;
    callsThisTurn: () => number;
  } {
    const fixed = { ...context };
    let turnCalls = 0;
    const caller: EmberCaller = async (req) => {
      const started = Date.now();
      let response: Awaited<ReturnType<EmberCaller>> | null = null;
      let httpStatus: number | null = null;
      let error: string | null = null;
      try {
        response = await this.base(req);
        httpStatus = 200;
      } catch (err) {
        error = err instanceof Error ? err.message : String(err);
        const match = /\(\d{3}\)/.exec(error);
        httpStatus = match ? Number(match[0].slice(1, -1)) : null;
        throw err;
      } finally {
        const latencyMs = Date.now() - started;
        const usage = response?.usage ?? null;
        const cost = costForUsage(usage);
        this.callCount += 1;
        turnCalls += 1;
        this.totalCost += cost;
        this.totalInput += usage?.inputTokens ?? 0;
        this.totalCached += usage?.cachedInputTokens ?? 0;
        this.totalOutput += usage?.outputTokens ?? 0;
        this.appendJsonl("calls.jsonl", {
          ...fixed,
          call: this.callCount,
          at: new Date().toISOString(),
          latencyMs,
          httpStatus,
          error,
          request: sanitizeForLog(req, this.registry),
          response: response
            ? {
                id: response.id,
                status: response.status,
                output: response.output,
                usage,
              }
            : null,
          costUsd: cost,
        });
        if (this.callCount % 25 === 0) {
          console.log(
            `[eval] ${this.callCount} calls so far, running total $${this.totalCost.toFixed(4)}`,
          );
        }
      }
      return response!;
    };
    return {
      caller,
      callsThisTurn: () => turnCalls,
    };
  }
}

// Run tasks with at most `concurrency` in flight. Tasks check `stopped()`
// before starting so the $1 stop finishes in-flight work cleanly.
export async function runPool<T>(
  tasks: (() => Promise<T>)[],
  concurrency: number,
  stopped: () => boolean,
): Promise<T[]> {
  const results: T[] = new Array(tasks.length);
  let next = 0;
  const workers = Array.from(
    { length: Math.max(1, Math.min(concurrency, tasks.length)) },
    async () => {
      while (true) {
        if (stopped()) return;
        const i = next;
        next += 1;
        if (i >= tasks.length) return;
        results[i] = await tasks[i]!();
      }
    },
  );
  await Promise.all(workers);
  return results.filter((r) => r !== undefined);
}

export function median(values: number[]): number {
  if (values.length === 0) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 0
    ? (sorted[mid - 1]! + sorted[mid]!) / 2
    : sorted[mid]!;
}

export function fmtUsd(usd: number): string {
  return `$${usd.toFixed(4)}`;
}

export function fmtMs(ms: number): string {
  return `${(ms / 1000).toFixed(1)}s`;
}
