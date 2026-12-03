import { applyEdits } from "./applyEdits";
import {
  buildRequestBody,
  costForUsage,
  worstCaseCostUsd,
  EDIT_PROMPT_CACHE_KEY,
  MAX_OUTPUT_TOKENS,
  REFERENCE_MAX_OUTPUT_TOKENS,
  VISUAL_CHECK_MAX_OUTPUT_TOKENS,
  type EmberCaller,
  type EmberInputItem,
  type EmberResponse,
  type FunctionCallOutputItem,
  type MessageOutputItem,
} from "./ember";
import { validateTemplate } from "./liquid";
import {
  EDIT_INSTRUCTIONS,
  EDIT_RETRY_HINT,
  NUDGE_CALL_A_TOOL,
  REFERENCE_INSTRUCTIONS,
  REFERENCE_RETRY_HINT,
  VALIDATION_ERROR_FEEDBACK,
  VISUAL_CHECK_INSTRUCTIONS,
} from "./prompts";
import { buildEditTools, buildReferenceTools, buildVisualCheckTools } from "./tools";
import type { Shop, Template } from "./types";

export type ChainInfo = {
  responseId: string;
  callId: string;
  tool: string;
  storedBytes: number;
};

export type TurnResult =
  | { kind: "template"; source: string; summary: string; name?: string; images: string[] }
  | { kind: "clarification"; question: string; options: string[]; chain: ChainInfo }
  | { kind: "reply"; message: string; chain?: ChainInfo }
  | { kind: "rejected"; reason: string }
  | { kind: "error"; message: string };

export type VisualCheckResult =
  | { kind: "kept" }
  | { kind: "template"; source: string; summary: string; images: string[] }
  | { kind: "error"; message: string };

export interface TurnBudget {
  reserve(usd: number): Promise<string | null>;
  settle(reservationId: string, actualUsd: number): Promise<void>;
}

const MAX_ATTEMPTS = 3;
const TOO_BIG_MESSAGE =
  "That change is too big for one step. Try asking for something smaller.";
const GENERIC_ERROR_MESSAGE =
  "Flint couldn't make that change cleanly. Try rewording it.";
const REFERENCE_FAILED_MESSAGE =
  "Flint couldn't build a slip from that image. Try a clearer picture or a different one.";
const IMAGE_NAME_PATTERN = /^[a-z][a-z0-9_]{0,31}$/;
const OUT_OF_BUDGET_MESSAGE = "Flint is out of budget. Try again later.";
const MODEL_UNREACHABLE_MESSAGE =
  "Flint couldn't reach the model right now. Try again in a moment.";

function getHttpStatus(err: unknown): number | null {
  if (err instanceof Error) {
    const maybe = err as Error & { status?: unknown; statusCode?: unknown };
    if (typeof maybe.status === "number") return maybe.status;
    if (typeof maybe.statusCode === "number") return maybe.statusCode;
    const match = /\((\d{3})\)/.exec(err.message);
    if (match) return Number(match[1]);
    const bare = /\b(400|404)\b/.exec(err.message);
    if (bare) return Number(bare[1]);
    return null;
  }
  if (err && typeof err === "object") {
    const obj = err as Record<string, unknown>;
    if (typeof obj.status === "number") return obj.status;
    if (typeof obj.statusCode === "number") return obj.statusCode;
  }
  return null;
}

export async function runEditTurn(args: {
  template: Template;
  shop: Shop;
  request: string;
  tryAgain?: boolean;
  images?: string[];
  chain?: ChainInfo | null;
  caller: EmberCaller;
  budget: TurnBudget;
  logError?: (error: unknown) => void;
  sleep?: (ms: number) => Promise<void>;
}): Promise<TurnResult> {
  const { template, shop, request, caller, budget, logError } = args;
  const tryAgain = args.tryAgain ?? false;
  const existingImages = args.images ?? [];
  const tools = buildEditTools();
  const incomingChain = args.chain ?? null;
  const incomingStoredBytes = incomingChain?.storedBytes ?? 0;
  const sleep =
    args.sleep ??
    ((ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms)));

  let chainActive = incomingChain !== null;
  let previousResponseId: string | undefined =
    incomingChain?.responseId !== undefined &&
    incomingChain?.responseId !== ""
      ? incomingChain.responseId
      : undefined;
  if (previousResponseId === undefined) chainActive = false;
  let pendingInput: EmberInputItem[] | null = null;
  let totalStoredBytes = incomingStoredBytes;
  let chained400Retries = 0;
  const CHAIN_RETRY_DELAYS = [500, 1000];

  const firstInput = (): EmberInputItem[] => {
    if (chainActive && incomingChain) {
      const items: EmberInputItem[] = [];
      if (incomingChain.callId) {
        items.push({
          type: "function_call_output",
          call_id: incomingChain.callId,
          output: "Shown to the seller.",
        });
      }
      items.push(userMessage(`Request: ${request}`));
      return items;
    }
    return [userMessage(firstAttemptContent(template, request, tryAgain, shop))];
  };

  for (let attempt = 1; attempt <= MAX_ATTEMPTS; attempt++) {
    const input = pendingInput ?? firstInput();
    const storedBytesForReservation = chainActive
      ? incomingStoredBytes
      : 0;

    const body = buildRequestBody({
      instructions: EDIT_INSTRUCTIONS,
      input,
      tools,
      previousResponseId,
      maxOutputTokens: MAX_OUTPUT_TOKENS,
      promptCacheKey: EDIT_PROMPT_CACHE_KEY,
    });
    const reservationId = await budget.reserve(
      worstCaseCostUsd(
        JSON.stringify(body),
        MAX_OUTPUT_TOKENS,
        storedBytesForReservation,
      ),
    );
    if (reservationId === null) {
      return { kind: "error", message: OUT_OF_BUDGET_MESSAGE };
    }

    let response: EmberResponse;
    try {
      response = await caller({
        instructions: EDIT_INSTRUCTIONS,
        input,
        tools,
        previousResponseId,
        maxOutputTokens: MAX_OUTPUT_TOKENS,
        promptCacheKey: EDIT_PROMPT_CACHE_KEY,
      });
      await budget.settle(reservationId, costForUsage(response.usage));
    } catch (err) {
      await budget.settle(reservationId, 0);
      const status = getHttpStatus(err);
      if (chainActive && (status === 400 || status === 404)) {
        if (status === 400 && chained400Retries < CHAIN_RETRY_DELAYS.length) {
          await sleep(CHAIN_RETRY_DELAYS[chained400Retries]!);
          chained400Retries += 1;
          attempt -= 1;
          continue;
        }
        chainActive = false;
        previousResponseId = undefined;
        pendingInput = null;
        attempt -= 1;
        continue;
      }
      logError?.(err);
      return { kind: "error", message: MODEL_UNREACHABLE_MESSAGE };
    }

    if (response.status === "incomplete") {
      return { kind: "error", message: TOO_BIG_MESSAGE };
    }

    totalStoredBytes += new TextEncoder().encode(
      JSON.stringify(body),
    ).length;
    previousResponseId = response.id;
    const isLastAttempt = attempt === MAX_ATTEMPTS;

    const chainFor = (toolName: string, callId: string): ChainInfo => ({
      responseId: response.id,
      callId,
      tool: toolName,
      storedBytes: totalStoredBytes,
    });

    const call = findFunctionCall(response);
    const text = findMessageText(response);

    if (!call) {
      if (text) {
        if (isLastAttempt)
          return { kind: "reply", message: text, chain: chainFor("reply", "") };
        pendingInput = [userMessage(NUDGE_CALL_A_TOOL)];
        continue;
      }
      if (isLastAttempt) return { kind: "error", message: GENERIC_ERROR_MESSAGE };
      pendingInput = [userMessage(feedback("The response was empty."))];
      continue;
    }

    if (call.name === "ask_clarification") {
      const parsed = parseArguments(call.arguments);
      const question =
        parsed && typeof parsed.question === "string" ? parsed.question : "";
      const options =
        parsed && Array.isArray(parsed.options)
          ? parsed.options.filter((o): o is string => typeof o === "string")
          : [];
      if (question)
        return {
          kind: "clarification",
          question,
          options,
          chain: chainFor("ask_clarification", call.callId),
        };
      if (isLastAttempt) return { kind: "error", message: GENERIC_ERROR_MESSAGE };
      pendingInput = [
        toolOutput(
          call,
          feedback("The clarification was missing a question."),
        ),
      ];
      continue;
    }

    if (call.name === "reply") {
      const parsed = parseArguments(call.arguments);
      const message =
        parsed && typeof parsed.message === "string" ? parsed.message : "";
      if (message)
        return {
          kind: "reply",
          message,
          chain: chainFor("reply", call.callId),
        };
      if (isLastAttempt) return { kind: "error", message: GENERIC_ERROR_MESSAGE };
      pendingInput = [
        toolOutput(call, feedback("The reply was empty.")),
      ];
      continue;
    }

    if (call.name === "edit_template") {
      const parsed = parseArguments(call.arguments);
      const edits = parseEdits(parsed);
      const summary =
        parsed && typeof parsed.summary === "string" ? parsed.summary : "";
      const imageNames = parseImageNames(parsed);
      if (edits === null) {
        if (isLastAttempt) return { kind: "error", message: GENERIC_ERROR_MESSAGE };
        pendingInput = [
          toolOutput(
            call,
            feedback("The edit arguments were malformed."),
          ),
        ];
        continue;
      }

      const invalidName = findInvalidImageName(imageNames);
      if (invalidName !== null) {
        if (isLastAttempt) return { kind: "error", message: GENERIC_ERROR_MESSAGE };
        pendingInput = [
          toolOutput(call, feedback(`Invalid image name "${invalidName}". Image names must be a lowercase letter, then lowercase letters, digits or _, at most 32 characters, and not "logo".`)),
        ];
        continue;
      }

      const applied = applyEdits(template.source, edits);
      if (!applied.ok) {
        if (isLastAttempt) return { kind: "error", message: GENERIC_ERROR_MESSAGE };
        pendingInput = [toolOutput(call, feedback(applied.error))];
        continue;
      }

      const mergedImages = mergeImageNames(existingImages, imageNames);
      const validation = validateTemplate(applied.source, shop, mergedImages);
      if (!validation.ok) {
        if (isLastAttempt) return { kind: "error", message: GENERIC_ERROR_MESSAGE };
        pendingInput = [toolOutput(call, feedback(validation.error))];
        continue;
      }

      return { kind: "template", source: applied.source, summary, images: mergedImages };
    }

    if (isLastAttempt) return { kind: "error", message: GENERIC_ERROR_MESSAGE };
    pendingInput = [toolOutput(call, feedback(`Unknown tool: ${call.name}`))];
  }

  return { kind: "error", message: GENERIC_ERROR_MESSAGE };
}

export async function runReferenceTurn(args: {
  shop: Shop;
  image: string;
  paper: "letter" | "4x6";
  message?: string;
  tryAgain?: boolean;
  caller: EmberCaller;
  budget: TurnBudget;
  logError?: (error: unknown) => void;
}): Promise<TurnResult> {
  const { shop, image, paper, caller, budget, logError } = args;
  const message = args.message ?? "";
  const tryAgain = args.tryAgain ?? false;
  const tools = buildReferenceTools();
  const maxOutputTokens = REFERENCE_MAX_OUTPUT_TOKENS;

  let previousResponseId: string | undefined;
  let pendingInput: EmberInputItem[] | null = null;

  const firstInput: EmberInputItem[] = [
    referenceUserMessage(image, paper, message, tryAgain),
  ];

  for (let attempt = 1; attempt <= MAX_ATTEMPTS; attempt++) {
    const input = pendingInput ?? firstInput;

    const body = buildRequestBody({
      instructions: REFERENCE_INSTRUCTIONS,
      input,
      tools,
      previousResponseId,
      maxOutputTokens,
    });
    const reservationId = await budget.reserve(
      worstCaseCostUsd(JSON.stringify(body), maxOutputTokens),
    );
    if (reservationId === null) {
      return { kind: "error", message: OUT_OF_BUDGET_MESSAGE };
    }

    let response: EmberResponse;
    try {
      response = await caller({
        instructions: REFERENCE_INSTRUCTIONS,
        input,
        tools,
        previousResponseId,
        maxOutputTokens,
      });
      await budget.settle(reservationId, costForUsage(response.usage));
    } catch (err) {
      await budget.settle(reservationId, 0);
      logError?.(err);
      return { kind: "error", message: MODEL_UNREACHABLE_MESSAGE };
    }

    if (response.status === "incomplete") {
      return { kind: "error", message: TOO_BIG_MESSAGE };
    }

    previousResponseId = response.id;
    const isLastAttempt = attempt === MAX_ATTEMPTS;

    const call = findFunctionCall(response);
    const text = findMessageText(response);

    if (!call) {
      if (text) {
        if (isLastAttempt) return { kind: "reply", message: text };
        pendingInput = [userMessage(NUDGE_CALL_A_TOOL)];
        continue;
      }
      if (isLastAttempt) return { kind: "error", message: REFERENCE_FAILED_MESSAGE };
      pendingInput = [userMessage(feedback("The response was empty."))];
      continue;
    }

    if (call.name === "reject_reference") {
      const parsed = parseArguments(call.arguments);
      const reason =
        parsed && typeof parsed.reason === "string" ? parsed.reason : "";
      if (reason) return { kind: "rejected", reason };
      if (isLastAttempt) return { kind: "error", message: REFERENCE_FAILED_MESSAGE };
      pendingInput = [
        toolOutput(call, feedback("The rejection was missing a reason.")),
      ];
      continue;
    }

    if (call.name === "create_template") {
      const parsed = parseArguments(call.arguments);
      const source =
        parsed && typeof parsed.source === "string" ? parsed.source : "";
      const name =
        parsed && typeof parsed.name === "string" ? parsed.name : "";
      const summary =
        parsed && typeof parsed.summary === "string" ? parsed.summary : "";
      const imageNames = parseImageNames(parsed);
      if (!source || !name) {
        if (isLastAttempt) return { kind: "error", message: REFERENCE_FAILED_MESSAGE };
        pendingInput = [
          toolOutput(call, feedback("The template arguments were malformed.")),
        ];
        continue;
      }

      const invalidName = findInvalidImageName(imageNames);
      if (invalidName !== null) {
        if (isLastAttempt) return { kind: "error", message: REFERENCE_FAILED_MESSAGE };
        pendingInput = [
          toolOutput(call, feedback(`Invalid image name "${invalidName}". Image names must be a lowercase letter, then lowercase letters, digits or _, at most 32 characters, and not "logo".`)),
        ];
        continue;
      }

      const images = mergeImageNames([], imageNames);
      const validation = validateTemplate(source, shop, images);
      if (!validation.ok) {
        if (isLastAttempt) return { kind: "error", message: REFERENCE_FAILED_MESSAGE };
        pendingInput = [toolOutput(call, feedback(validation.error))];
        continue;
      }

      return { kind: "template", source, summary, name, images };
    }

    if (isLastAttempt) return { kind: "error", message: REFERENCE_FAILED_MESSAGE };
    pendingInput = [toolOutput(call, feedback(`Unknown tool: ${call.name}`))];
  }

  return { kind: "error", message: REFERENCE_FAILED_MESSAGE };
}

export async function runVisualCheckTurn(args: {
  source: string;
  paper: "letter" | "4x6";
  images: string[];
  referenceImage: string;
  renderImage: string;
  message?: string;
  shop: Shop;
  caller: EmberCaller;
  budget: TurnBudget;
  logError?: (error: unknown) => void;
}): Promise<VisualCheckResult> {
  const { source, paper, images, referenceImage, renderImage, shop, caller, budget, logError } = args;
  const message = args.message ?? "";
  const tools = buildVisualCheckTools();
  const maxOutputTokens = VISUAL_CHECK_MAX_OUTPUT_TOKENS;

  let previousResponseId: string | undefined;
  let pendingInput: EmberInputItem[] | null = null;

  const firstInput: EmberInputItem[] = [
    visualCheckUserMessage(source, paper, message, referenceImage, renderImage),
  ];

  for (let attempt = 1; attempt <= MAX_ATTEMPTS; attempt++) {
    const input = pendingInput ?? firstInput;

    const body = buildRequestBody({
      instructions: VISUAL_CHECK_INSTRUCTIONS,
      input,
      tools,
      previousResponseId,
      maxOutputTokens,
    });
    const reservationId = await budget.reserve(
      worstCaseCostUsd(JSON.stringify(body), maxOutputTokens),
    );
    if (reservationId === null) {
      return { kind: "error", message: OUT_OF_BUDGET_MESSAGE };
    }

    let response: EmberResponse;
    try {
      response = await caller({
        instructions: VISUAL_CHECK_INSTRUCTIONS,
        input,
        tools,
        previousResponseId,
        maxOutputTokens,
      });
      await budget.settle(reservationId, costForUsage(response.usage));
    } catch (err) {
      await budget.settle(reservationId, 0);
      logError?.(err);
      return { kind: "error", message: MODEL_UNREACHABLE_MESSAGE };
    }

    if (response.status === "incomplete") {
      return { kind: "error", message: TOO_BIG_MESSAGE };
    }

    previousResponseId = response.id;
    const isLastAttempt = attempt === MAX_ATTEMPTS;

    const call = findFunctionCall(response);
    const text = findMessageText(response);

    if (!call) {
      if (text) {
        if (isLastAttempt) return { kind: "error", message: GENERIC_ERROR_MESSAGE };
        pendingInput = [userMessage(NUDGE_CALL_A_TOOL)];
        continue;
      }
      if (isLastAttempt) return { kind: "error", message: GENERIC_ERROR_MESSAGE };
      pendingInput = [userMessage(feedback("The response was empty."))];
      continue;
    }

    if (call.name === "keep_template") {
      return { kind: "kept" };
    }

    if (call.name === "edit_template") {
      const parsed = parseArguments(call.arguments);
      const edits = parseEdits(parsed);
      const summary =
        parsed && typeof parsed.summary === "string" ? parsed.summary : "";
      const imageNames = parseImageNames(parsed);
      if (edits === null) {
        if (isLastAttempt) return { kind: "error", message: GENERIC_ERROR_MESSAGE };
        pendingInput = [
          toolOutput(
            call,
            feedback("The edit arguments were malformed."),
          ),
        ];
        continue;
      }

      const invalidName = findInvalidImageName(imageNames);
      if (invalidName !== null) {
        if (isLastAttempt) return { kind: "error", message: GENERIC_ERROR_MESSAGE };
        pendingInput = [
          toolOutput(call, feedback(`Invalid image name "${invalidName}". Image names must be a lowercase letter, then lowercase letters, digits or _, at most 32 characters, and not "logo".`)),
        ];
        continue;
      }

      const applied = applyEdits(source, edits);
      if (!applied.ok) {
        if (isLastAttempt) return { kind: "error", message: GENERIC_ERROR_MESSAGE };
        pendingInput = [toolOutput(call, feedback(applied.error))];
        continue;
      }

      const mergedImages = mergeImageNames(images, imageNames);
      const validation = validateTemplate(applied.source, shop, mergedImages);
      if (!validation.ok) {
        if (isLastAttempt) return { kind: "error", message: GENERIC_ERROR_MESSAGE };
        pendingInput = [toolOutput(call, feedback(validation.error))];
        continue;
      }

      return { kind: "template", source: applied.source, summary, images: mergedImages };
    }

    if (isLastAttempt) return { kind: "error", message: GENERIC_ERROR_MESSAGE };
    pendingInput = [toolOutput(call, feedback(`Unknown tool: ${call.name}`))];
  }

  return { kind: "error", message: GENERIC_ERROR_MESSAGE };
}

function userMessage(content: string): EmberInputItem {
  return { type: "message", role: "user", content };
}

function toolOutput(call: FunctionCallOutputItem, output: string): EmberInputItem {
  return { type: "function_call_output", call_id: call.callId, output };
}

function feedback(error: string): string {
  return VALIDATION_ERROR_FEEDBACK.split("{error}").join(error);
}

function itemOptionsLine(shop: Shop): string {
  const names: string[] = [];
  const valuesByName = new Map<string, string[]>();
  const seenValues = new Map<string, Set<string>>();
  for (const order of shop.orders) {
    for (const lineItem of order.lineItems) {
      for (const [name, value] of Object.entries(lineItem.options)) {
        if (!valuesByName.has(name)) {
          valuesByName.set(name, []);
          seenValues.set(name, new Set<string>());
          names.push(name);
        }
        const seen = seenValues.get(name)!;
        if (!seen.has(value)) {
          seen.add(value);
          valuesByName.get(name)!.push(value);
        }
      }
    }
  }
  if (names.length === 0) return "";
  const parts = names.map((name) => {
    const examples = valuesByName.get(name)!.slice(0, 3).join(", ");
    return `${name} (e.g. ${examples})`;
  });
  return `Item options in this shop: ${parts.join(", ")}`;
}

function firstAttemptContent(
  template: Template,
  request: string,
  tryAgain: boolean,
  shop: Shop,
): string {
  const parts = [`Paper: ${template.paper}`];
  const optionsLine = itemOptionsLine(shop);
  if (optionsLine) parts.push(optionsLine);
  parts.push(
    "Template source:",
    template.source,
    "User request:",
    request,
  );
  if (tryAgain) parts.push(EDIT_RETRY_HINT);
  return parts.join("\n");
}

function findFunctionCall(
  response: { output: unknown[] },
): FunctionCallOutputItem | null {
  for (const item of response.output) {
    if (
      item &&
      typeof item === "object" &&
      (item as { type?: unknown }).type === "function_call"
    ) {
      return item as FunctionCallOutputItem;
    }
  }
  return null;
}

function findMessageText(response: { output: unknown[] }): string {
  for (const item of response.output) {
    if (
      item &&
      typeof item === "object" &&
      (item as { type?: unknown }).type === "message"
    ) {
      return (item as MessageOutputItem).text;
    }
  }
  return "";
}

function parseArguments(raw: string): Record<string, unknown> | null {
  try {
    const parsed: unknown = JSON.parse(raw);
    if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
      return parsed as Record<string, unknown>;
    }
    return null;
  } catch {
    return null;
  }
}

function parseEdits(
  parsed: Record<string, unknown> | null,
): { find: string; replace: string }[] | null {
  if (!parsed || !Array.isArray(parsed.edits)) return null;
  const edits: { find: string; replace: string }[] = [];
  for (const item of parsed.edits) {
    if (
      !item ||
      typeof item !== "object" ||
      typeof (item as { find?: unknown }).find !== "string" ||
      typeof (item as { replace?: unknown }).replace !== "string"
    ) {
      return null;
    }
    edits.push(item as { find: string; replace: string });
  }
  return edits;
}

function referenceUserMessage(
  image: string,
  paper: "letter" | "4x6",
  message: string,
  tryAgain: boolean,
): EmberInputItem {
  const parts = [`Paper: ${paper}`];
  if (message) parts.push(`Seller's message: ${message}`);
  if (tryAgain) parts.push(REFERENCE_RETRY_HINT);
  return {
    type: "message",
    role: "user",
    content: [
      { type: "input_text", text: parts.join("\n") },
      { type: "input_image", image_url: image },
    ],
  };
}

function visualCheckUserMessage(
  source: string,
  paper: "letter" | "4x6",
  message: string,
  referenceImage: string,
  renderImage: string,
): EmberInputItem {
  const parts = [`Paper: ${paper}`];
  if (message) parts.push(`Seller's message: ${message}`);
  parts.push("Template source:", source);
  return {
    type: "message",
    role: "user",
    content: [
      { type: "input_text", text: parts.join("\n") },
      { type: "input_text", text: "Reference:" },
      { type: "input_image", image_url: referenceImage },
      { type: "input_text", text: "Your slip:" },
      { type: "input_image", image_url: renderImage },
    ],
  };
}

function findInvalidImageName(names: string[]): string | null {
  for (const name of names) {
    if (!IMAGE_NAME_PATTERN.test(name) || name === "logo") return name;
  }
  return null;
}

function mergeImageNames(existing: string[], declared: string[]): string[] {
  const merged = [...existing];
  for (const name of declared) {
    if (!merged.includes(name)) merged.push(name);
  }
  return merged;
}

function parseImageNames(parsed: Record<string, unknown> | null): string[] {
  if (!parsed || !Array.isArray(parsed.images)) return [];
  const names: string[] = [];
  for (const item of parsed.images) {
    if (
      item &&
      typeof item === "object" &&
      typeof (item as { name?: unknown }).name === "string"
    ) {
      names.push((item as { name: string }).name);
    }
  }
  return names;
}
