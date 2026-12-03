import type { EmberTool } from "./tools";

export const EMBER_MODEL = "muse-ember-1.0";
export const MAX_OUTPUT_TOKENS = 4000;
export const REFERENCE_MAX_OUTPUT_TOKENS = 12000;
export const VISUAL_CHECK_MAX_OUTPUT_TOKENS = 8000;
export const EDIT_PROMPT_CACHE_KEY = "flint-edit-v1";

const UNCACHED_INPUT_PER_M = 0.1;
const CACHED_INPUT_PER_M = 0.004;
const OUTPUT_PER_M = 0.5;

export type Usage = {
  inputTokens: number;
  cachedInputTokens: number;
  outputTokens: number;
};

export type EmberContentPart =
  | { type: "input_text"; text: string }
  | { type: "input_image"; image_url: string };

export type EmberInputItem =
  | { type: "message"; role: "user"; content: string | EmberContentPart[] }
  | { type: "function_call_output"; call_id: string; output: string };

export type EmberCallerRequest = {
  instructions: string;
  input: EmberInputItem[];
  tools: EmberTool[];
  previousResponseId?: string;
  maxOutputTokens?: number;
  promptCacheKey?: string;
};

export type FunctionCallOutputItem = {
  type: "function_call";
  callId: string;
  name: string;
  arguments: string;
};

export type MessageOutputItem = { type: "message"; text: string };

export type EmberOutputItem =
  | FunctionCallOutputItem
  | MessageOutputItem
  | { type: string };

export type EmberResponse = {
  id: string;
  status: string;
  output: EmberOutputItem[];
  usage: Usage | null;
};

export type EmberCaller = (req: EmberCallerRequest) => Promise<EmberResponse>;

export class EmberHttpError extends Error {
  status: number;
  constructor(status: number, detail: string) {
    super(
      `Ember request failed (${status})${detail ? `: ${detail}` : ""}`,
    );
    this.name = "EmberHttpError";
    this.status = status;
  }
}

export function buildRequestBody(req: EmberCallerRequest): Record<string, unknown> {
  const body: Record<string, unknown> = {
    model: EMBER_MODEL,
    instructions: req.instructions,
    input: req.input,
    tools: req.tools,
    tool_choice: "auto",
    parallel_tool_calls: false,
    reasoning: { effort: "low" },
    max_output_tokens: req.maxOutputTokens ?? MAX_OUTPUT_TOKENS,
    store: true,
    prompt_cache_key: req.promptCacheKey ?? EDIT_PROMPT_CACHE_KEY,
  };
  if (req.previousResponseId) {
    body.previous_response_id = req.previousResponseId;
  }
  return body;
}

export function costForUsage(usage: Usage | null): number {
  if (!usage) return 0;
  const uncached = usage.inputTokens - usage.cachedInputTokens;
  return (
    (uncached * UNCACHED_INPUT_PER_M +
      usage.cachedInputTokens * CACHED_INPUT_PER_M +
      usage.outputTokens * OUTPUT_PER_M) /
    1_000_000
  );
}

export function worstCaseCostUsd(
  bodyJson: string,
  maxOutputTokens: number = MAX_OUTPUT_TOKENS,
  extraBytes: number = 0,
): number {
  const bodyBytes = new TextEncoder().encode(bodyJson).length + extraBytes;
  return (
    (bodyBytes * UNCACHED_INPUT_PER_M + maxOutputTokens * OUTPUT_PER_M) /
    1_000_000
  );
}

export function parseEmberResponse(json: unknown): EmberResponse {
  const root = (json ?? {}) as Record<string, unknown>;
  const id = typeof root.id === "string" ? root.id : "";
  const status = typeof root.status === "string" ? root.status : "";
  const rawOutput = Array.isArray(root.output) ? root.output : [];
  const output: EmberOutputItem[] = rawOutput.map((item) => {
    const obj = (item ?? {}) as Record<string, unknown>;
    if (obj.type === "function_call") {
      return {
        type: "function_call",
        callId: typeof obj.call_id === "string" ? obj.call_id : "",
        name: typeof obj.name === "string" ? obj.name : "",
        arguments: typeof obj.arguments === "string" ? obj.arguments : "",
      };
    }
    if (obj.type === "message") {
      const content = Array.isArray(obj.content) ? obj.content : [];
      const text = content
        .map((c) => {
          const part = (c ?? {}) as Record<string, unknown>;
          return typeof part.text === "string" ? part.text : "";
        })
        .join("");
      return { type: "message", text };
    }
    const type = typeof obj.type === "string" ? obj.type : "unknown";
    return { type };
  });

  let usage: Usage | null = null;
  if (root.usage && typeof root.usage === "object") {
    const raw = root.usage as Record<string, unknown>;
    const details =
      raw.input_tokens_details && typeof raw.input_tokens_details === "object"
        ? (raw.input_tokens_details as Record<string, unknown>)
        : {};
    usage = {
      inputTokens: typeof raw.input_tokens === "number" ? raw.input_tokens : 0,
      cachedInputTokens:
        typeof details.cached_tokens === "number" ? details.cached_tokens : 0,
      outputTokens: typeof raw.output_tokens === "number" ? raw.output_tokens : 0,
    };
  }

  return { id, status, output, usage };
}

export function createEmberCaller(baseUrl: string, apiKey: string): EmberCaller {
  const url = `${baseUrl.replace(/\/+$/, "")}/v1/responses`;
  return async (req: EmberCallerRequest): Promise<EmberResponse> => {
    const body = buildRequestBody(req);
    const res = await fetch(url, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${apiKey}`,
      },
      body: JSON.stringify(body),
    });
    if (!res.ok) {
      const detail = await res.text().catch(() => "");
      throw new EmberHttpError(res.status, detail);
    }
    const json: unknown = await res.json();
    return parseEmberResponse(json);
  };
}
