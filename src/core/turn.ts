import { applyEdits } from "./applyEdits";
import {
  buildRequestBody,
  costForUsage,
  worstCaseCostUsd,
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
  VALIDATION_ERROR_FEEDBACK,
} from "./prompts";
import { buildEditTools } from "./tools";
import type { Shop, Template } from "./types";

export type TurnResult =
  | { kind: "template"; source: string; summary: string }
  | { kind: "clarification"; question: string; options: string[] }
  | { kind: "reply"; message: string }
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
const OUT_OF_BUDGET_MESSAGE = "Flint is out of budget. Try again later.";
const MODEL_UNREACHABLE_MESSAGE =
  "Flint couldn't reach the model right now. Try again in a moment.";

export async function runEditTurn(args: {
  template: Template;
  shop: Shop;
  request: string;
  tryAgain?: boolean;
  caller: EmberCaller;
  budget: TurnBudget;
  logError?: (error: unknown) => void;
}): Promise<TurnResult> {
  const { template, shop, request, caller, budget, logError } = args;
  const tryAgain = args.tryAgain ?? false;
  const tools = buildEditTools();

  let previousResponseId: string | undefined;
  let pendingInput: EmberInputItem[] | null = null;

  for (let attempt = 1; attempt <= MAX_ATTEMPTS; attempt++) {
    const input =
      pendingInput ?? [userMessage(firstAttemptContent(template, request, tryAgain))];

    const body = buildRequestBody({
      instructions: EDIT_INSTRUCTIONS,
      input,
      tools,
      previousResponseId,
    });
    const reservationId = await budget.reserve(
      worstCaseCostUsd(JSON.stringify(body)),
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
      if (question) return { kind: "clarification", question, options };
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
      if (message) return { kind: "reply", message };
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

      const applied = applyEdits(template.source, edits);
      if (!applied.ok) {
        if (isLastAttempt) return { kind: "error", message: GENERIC_ERROR_MESSAGE };
        pendingInput = [toolOutput(call, feedback(applied.error))];
        continue;
      }

      const validation = validateTemplate(applied.source, shop, imageNames);
      if (!validation.ok) {
        if (isLastAttempt) return { kind: "error", message: GENERIC_ERROR_MESSAGE };
        pendingInput = [toolOutput(call, feedback(validation.error))];
        continue;
      }

      return { kind: "template", source: applied.source, summary };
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

function firstAttemptContent(
  template: Template,
  request: string,
  tryAgain: boolean,
): string {
  const parts = [
    `Paper: ${template.paper}`,
    "Template source:",
    template.source,
    "User request:",
    request,
  ];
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
