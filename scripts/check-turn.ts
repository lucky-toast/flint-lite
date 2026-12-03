import { applyEdits } from "../src/core/applyEdits";
import { shop, shops } from "../src/core/data/shop";
import { classicSource, templates } from "../src/core/data/templates";
import {
  buildRequestBody,
  EmberHttpError,
  EDIT_PROMPT_CACHE_KEY,
  type EmberCaller,
  type EmberCallerRequest,
  type EmberResponse,
} from "../src/core/ember";
import { validateTemplate } from "../src/core/liquid";
import { EDIT_INSTRUCTIONS } from "../src/core/prompts";
import {
  runEditTurn,
  runReferenceTurn,
  runVisualCheckTurn,
  type TurnBudget,
  type TurnResult,
} from "../src/core/turn";
import type { Template } from "../src/core/types";

const template: Template = templates[0]!;

type TestCase = {
  name: string;
  run: () => Promise<void> | void;
};

let failures = 0;

function assert(condition: boolean, message: string): void {
  if (!condition) throw new Error(message);
}

function assertEqual(actual: unknown, expected: unknown, message: string): void {
  if (actual !== expected) {
    throw new Error(`${message} (got ${JSON.stringify(actual)}, want ${JSON.stringify(expected)})`);
  }
}

class MemoryBudget implements TurnBudget {
  spent = 0;
  reserved = 0;
  settleCount = 0;
  private reservations = new Map<string, number>();
  private sequence = 0;

  async reserve(usd: number): Promise<string | null> {
    if (this.spent + this.reserved + usd > 0.5) return null;
    const id = `reservation-${++this.sequence}`;
    this.reservations.set(id, usd);
    this.reserved += usd;
    return id;
  }

  async settle(reservationId: string, actualUsd: number): Promise<void> {
    const held = this.reservations.get(reservationId);
    if (held === undefined) return;
    this.reservations.delete(reservationId);
    this.reserved -= held;
    this.spent += actualUsd;
    this.settleCount += 1;
  }
}

function scriptedCaller(responses: EmberResponse[]): {
  caller: EmberCaller;
  requests: EmberCallerRequest[];
} {
  const requests: EmberCallerRequest[] = [];
  let index = 0;
  const caller: EmberCaller = async (req) => {
    requests.push(req);
    const response = responses[index] ?? responses[responses.length - 1];
    index += 1;
    if (!response) throw new Error("scripted caller has no responses");
    return response;
  };
  return { caller, requests };
}

function functionCallResponse(
  name: string,
  args: unknown,
  id: string,
  callId = "call-1",
): EmberResponse {
  return {
    id,
    status: "completed",
    output: [
      {
        type: "function_call",
        callId,
        name,
        arguments: JSON.stringify(args),
      },
    ],
    usage: { inputTokens: 200, cachedInputTokens: 50, outputTokens: 80 },
  };
}

function textResponse(text: string, id: string): EmberResponse {
  return {
    id,
    status: "completed",
    output: [{ type: "message", text }],
    usage: { inputTokens: 120, cachedInputTokens: 0, outputTokens: 30 },
  };
}

async function expectTemplateResult(
  result: TurnResult,
  name: string,
): Promise<{ source: string; summary: string }> {
  assertEqual(result.kind, "template", `${name}: expected template result`);
  if (result.kind !== "template") throw new Error("unreachable");
  return result;
}

const cases: TestCase[] = [
  {
    name: "clean edit that validates",
    run: async () => {
      assert(
        classicSource.includes("Thank you"),
        "fixture: classic template should contain 'Thank you' exactly once",
      );
      const { caller } = scriptedCaller([
        functionCallResponse(
          "edit_template",
          {
            edits: [{ find: "Thank you", replace: "Thanks so much" }],
            summary: "Warmer thank-you line",
          },
          "resp-1",
        ),
      ]);
      const budget = new MemoryBudget();
      const result = await runEditTurn({
        template,
        shop,
        request: "Make the thank-you warmer",
        caller,
        budget,
      });
      const { source, summary } = await expectTemplateResult(result, "clean edit");
      assert(source.includes("Thanks so much"), "clean edit: new source should contain replacement");
      assert(!source.includes("Thank you"), "clean edit: old text should be gone");
      assertEqual(summary, "Warmer thank-you line", "clean edit: summary");
      assertEqual(budget.settleCount, 1, "clean edit: budget settled once");
      assert(budget.reserved === 0, "clean edit: all reservations released");
    },
  },
  {
    name: "find matches 0 times, then good retry",
    run: async () => {
      const { caller, requests } = scriptedCaller([
        functionCallResponse(
          "edit_template",
          {
            edits: [
              {
                find: "this text is definitely not in the template",
                replace: "x",
              },
            ],
            summary: "bad",
          },
          "resp-bad",
          "call-bad",
        ),
        functionCallResponse(
          "edit_template",
          {
            edits: [{ find: "Thank you", replace: "Thanks" }],
            summary: "retry worked",
          },
          "resp-good",
          "call-good",
        ),
      ]);
      const budget = new MemoryBudget();
      const result = await runEditTurn({
        template,
        shop,
        request: "Warm it up",
        caller,
        budget,
      });
      const { source } = await expectTemplateResult(result, "retry after 0 matches");
      assert(source.includes("Thanks"), "retry: replacement applied on second attempt");
      assertEqual(requests.length, 2, "retry: two model calls");
      assertEqual(
        requests[1]?.previousResponseId,
        "resp-bad",
        "retry: second call chains previous_response_id",
      );
      const secondInput = requests[1]?.input[0];
      assert(
        secondInput?.type === "function_call_output",
        "retry: second call sends a function_call_output",
      );
      if (secondInput?.type === "function_call_output") {
        assertEqual(secondInput.call_id, "call-bad", "retry: function_call_output call_id");
      }
      assertEqual(budget.settleCount, 2, "retry: budget settled on both attempts");
    },
  },
  {
    name: "text-only answer three times returns text as reply",
    run: async () => {
      const { caller, requests } = scriptedCaller([
        textResponse("first", "resp-t1"),
        textResponse("second", "resp-t2"),
        textResponse("third", "resp-t3"),
      ]);
      const budget = new MemoryBudget();
      const result = await runEditTurn({
        template,
        shop,
        request: "Explain the template",
        caller,
        budget,
      });
      assertEqual(result.kind, "reply", "text-only: expected reply result");
      if (result.kind === "reply") {
        assertEqual(result.message, "third", "text-only: last text wins");
      }
      assertEqual(requests.length, 3, "text-only: three attempts");
      assertEqual(
        requests[1]?.previousResponseId,
        "resp-t1",
        "text-only: retry chains previous_response_id",
      );
      assertEqual(
        requests[2]?.previousResponseId,
        "resp-t2",
        "text-only: second retry chains previous_response_id",
      );
      assertEqual(budget.settleCount, 3, "text-only: budget settled every time");
    },
  },
  {
    name: "truncated response",
    run: async () => {
      const { caller, requests } = scriptedCaller([
        {
          id: "resp-trunc",
          status: "incomplete",
          output: [],
          usage: { inputTokens: 300, cachedInputTokens: 0, outputTokens: 10 },
        },
      ]);
      const budget = new MemoryBudget();
      const result = await runEditTurn({
        template,
        shop,
        request: "Rewrite everything",
        caller,
        budget,
      });
      assertEqual(result.kind, "error", "truncated: expected error result");
      if (result.kind === "error") {
        assertEqual(
          result.message,
          "That change is too big for one step. Try asking for something smaller.",
          "truncated: message",
        );
      }
      assertEqual(requests.length, 1, "truncated: no retry");
      assertEqual(budget.settleCount, 1, "truncated: budget settled");
    },
  },
  {
    name: "edit that fails validation three times",
    run: async () => {
      const badArgs = {
        edits: [{ find: "{{ shop.name }}", replace: "{{ order.not_a_field }}" }],
        summary: "bad",
      };
      const { caller, requests } = scriptedCaller([
        functionCallResponse("edit_template", badArgs, "resp-v1", "call-v1"),
        functionCallResponse("edit_template", badArgs, "resp-v2", "call-v2"),
        functionCallResponse("edit_template", badArgs, "resp-v3", "call-v3"),
      ]);
      const budget = new MemoryBudget();
      const result = await runEditTurn({
        template,
        shop,
        request: "Break the template",
        caller,
        budget,
      });
      assertEqual(result.kind, "error", "validation failures: expected error result");
      if (result.kind === "error") {
        assertEqual(
          result.message,
          "Flint couldn't make that change cleanly. Try rewording it.",
          "validation failures: message",
        );
      }
      assertEqual(requests.length, 3, "validation failures: three attempts");
      assertEqual(budget.settleCount, 3, "validation failures: budget settled every time");
      assert(budget.reserved === 0, "validation failures: reservations released");
    },
  },
  {
    name: "ask_clarification",
    run: async () => {
      const { caller } = scriptedCaller([
        functionCallResponse(
          "ask_clarification",
          { question: "Which header style?", options: ["Big", "Small"] },
          "resp-q",
        ),
      ]);
      const budget = new MemoryBudget();
      const result = await runEditTurn({
        template,
        shop,
        request: "Change the header",
        caller,
        budget,
      });
      assertEqual(result.kind, "clarification", "clarification: expected kind");
      if (result.kind === "clarification") {
        assertEqual(result.question, "Which header style?", "clarification: question");
        assertEqual(result.options.length, 2, "clarification: options count");
        assertEqual(result.options[0], "Big", "clarification: first option");
      }
      assertEqual(budget.settleCount, 1, "clarification: budget settled");
    },
  },
  {
    name: "caller throws returns friendly error without raw details",
    run: async () => {
      const rawMessage =
        'Ember request failed (401): {"error":{"code":"invalid_api_key","message":"secret detail"}}';
      const caller: EmberCaller = async () => {
        throw new Error(rawMessage);
      };
      const logged: unknown[] = [];
      const budget = new MemoryBudget();
      const result = await runEditTurn({
        template,
        shop,
        request: "Change the header",
        caller,
        budget,
        logError: (error) => {
          logged.push(error);
        },
      });
      assertEqual(result.kind, "error", "caller error: expected error result");
      if (result.kind === "error") {
        assertEqual(
          result.message,
          "Flint couldn't reach the model right now. Try again in a moment.",
          "caller error: friendly message",
        );
        assert(
          !result.message.includes("401") &&
            !result.message.includes("invalid_api_key") &&
            !result.message.includes("secret detail"),
          "caller error: raw error text must not appear in result",
        );
      }
      assertEqual(logged.length, 1, "caller error: full error logged via logError");
      assert(
        logged[0] instanceof Error && logged[0].message.includes("401"),
        "caller error: logged error carries raw details",
      );
      assertEqual(budget.settleCount, 1, "caller error: budget settled once");
      assert(budget.reserved === 0, "caller error: reservations released");
      assertEqual(budget.spent, 0, "caller error: nothing spent on failed call");
    },
  },
  {
    name: "reference turn: create_template validates",
    run: async () => {
      const { caller, requests } = scriptedCaller([
        functionCallResponse(
          "create_template",
          { source: classicSource, name: "From Photo", summary: "Now matches your photo" },
          "resp-ref-1",
        ),
      ]);
      const budget = new MemoryBudget();
      const result = await runReferenceTurn({
        shop,
        image: "data:image/jpeg,abc",
        paper: "letter",
        caller,
        budget,
      });
      assertEqual(result.kind, "template", "reference create: expected template result");
      if (result.kind !== "template") throw new Error("unreachable");
      assertEqual(result.source, classicSource, "reference create: source");
      assertEqual(result.name, "From Photo", "reference create: name");
      assertEqual(result.summary, "Now matches your photo", "reference create: summary");
      assert(Array.isArray(result.images) && result.images.length === 0, "reference create: no images");
      assertEqual(requests.length, 1, "reference create: one model call");
      assertEqual(requests[0]?.maxOutputTokens, 12000, "reference create: max_output_tokens 12000");
      const firstInput = requests[0]?.input[0];
      assert(firstInput?.type === "message", "reference create: first input is a message");
      if (firstInput?.type === "message" && Array.isArray(firstInput.content)) {
        const imagePart = firstInput.content.find((p) => p.type === "input_image");
        assert(imagePart !== undefined, "reference create: input contains input_image part");
        if (imagePart?.type === "input_image") {
          assertEqual(imagePart.image_url, "data:image/jpeg,abc", "reference create: image_url");
        }
      } else {
        throw new Error("reference create: input content should be a parts array");
      }
      assertEqual(budget.settleCount, 1, "reference create: budget settled once");
    },
  },
  {
    name: "reference turn: undeclared assets.banner fails, then declared passes",
    run: async () => {
      const bannerSource = classicSource.replace(
        "{{ assets.logo }}",
        "{{ assets.banner }}",
      );
      assert(!bannerSource.includes("{{ assets.logo }}"), "fixture: banner source should drop logo ref");
      const { caller, requests } = scriptedCaller([
        functionCallResponse(
          "create_template",
          { source: bannerSource, name: "Banner", summary: "with banner" },
          "resp-banner-bad",
          "call-banner-bad",
        ),
        functionCallResponse(
          "create_template",
          {
            source: bannerSource,
            name: "Banner",
            summary: "with banner",
            images: [{ name: "banner", description: "A banner image" }],
          },
          "resp-banner-good",
          "call-banner-good",
        ),
      ]);
      const budget = new MemoryBudget();
      const result = await runReferenceTurn({
        shop,
        image: "data:image/png,xyz",
        paper: "4x6",
        caller,
        budget,
      });
      assertEqual(result.kind, "template", "banner retry: expected template result");
      if (result.kind !== "template") throw new Error("unreachable");
      assert(result.images.includes("banner"), "banner retry: declared image kept");
      assertEqual(requests.length, 2, "banner retry: two model calls");
      assertEqual(
        requests[1]?.previousResponseId,
        "resp-banner-bad",
        "banner retry: chains previous_response_id",
      );
      assertEqual(budget.settleCount, 2, "banner retry: budget settled twice");
    },
  },
  {
    name: "reference turn: invalid image name is sent back and retried",
    run: async () => {
      const { caller, requests } = scriptedCaller([
        functionCallResponse(
          "create_template",
          {
            source: classicSource,
            name: "Bad Image",
            summary: "bad image name",
            images: [{ name: "Bad-Name", description: "oops" }],
          },
          "resp-img-bad",
          "call-img-bad",
        ),
        functionCallResponse(
          "create_template",
          {
            source: classicSource,
            name: "Good Image",
            summary: "good image name",
            images: [{ name: "banner", description: "fine" }],
          },
          "resp-img-good",
          "call-img-good",
        ),
      ]);
      const budget = new MemoryBudget();
      const result = await runReferenceTurn({
        shop,
        image: "data:image/jpeg,abc",
        paper: "letter",
        caller,
        budget,
      });
      assertEqual(result.kind, "template", "invalid image name: expected template after retry");
      if (result.kind !== "template") throw new Error("unreachable");
      assertEqual(requests.length, 2, "invalid image name: two model calls");
      const retryInput = requests[1]?.input[0];
      assert(
        retryInput?.type === "function_call_output",
        "invalid image name: retry sends function_call_output",
      );
      if (retryInput?.type === "function_call_output") {
        assert(
          retryInput.output.includes("Bad-Name"),
          "invalid image name: feedback names the bad name",
        );
      }
      assert(result.images.includes("banner"), "invalid image name: good image kept");
      assert(!result.images.includes("Bad-Name"), "invalid image name: bad image dropped");
    },
  },
  {
    name: "reference turn: reject_reference returns rejected",
    run: async () => {
      const { caller } = scriptedCaller([
        functionCallResponse(
          "reject_reference",
          { reason: "That is a receipt, not a packing slip." },
          "resp-reject",
        ),
      ]);
      const budget = new MemoryBudget();
      const result = await runReferenceTurn({
        shop,
        image: "data:image/jpeg,abc",
        paper: "letter",
        caller,
        budget,
      });
      assertEqual(result.kind, "rejected", "reject_reference: expected rejected result");
      if (result.kind === "rejected") {
        assertEqual(
          result.reason,
          "That is a receipt, not a packing slip.",
          "reject_reference: reason",
        );
      }
      assertEqual(budget.settleCount, 1, "reject_reference: budget settled once");
    },
  },
  {
    name: "reference turn: text-only three times returns reply",
    run: async () => {
      const { caller, requests } = scriptedCaller([
        textResponse("first", "resp-rt1"),
        textResponse("second", "resp-rt2"),
        textResponse("third", "resp-rt3"),
      ]);
      const budget = new MemoryBudget();
      const result = await runReferenceTurn({
        shop,
        image: "data:image/jpeg,abc",
        paper: "letter",
        caller,
        budget,
      });
      assertEqual(result.kind, "reply", "reference text-only: expected reply result");
      if (result.kind === "reply") {
        assertEqual(result.message, "third", "reference text-only: last text wins");
      }
      assertEqual(requests.length, 3, "reference text-only: three attempts");
      assertEqual(budget.settleCount, 3, "reference text-only: budget settled every time");
    },
  },
  {
    name: "edit turn: images from a previous build are kept and merged",
    run: async () => {
      const { caller } = scriptedCaller([
        functionCallResponse(
          "edit_template",
          {
            edits: [{ find: "Thank you", replace: "Thanks" }],
            summary: "kept images",
            images: [{ name: "extra", description: "new image" }],
          },
          "resp-merge",
        ),
      ]);
      const budget = new MemoryBudget();
      const result = await runEditTurn({
        template,
        shop,
        request: "Warm it up",
        images: ["banner"],
        caller,
        budget,
      });
      assertEqual(result.kind, "template", "edit merge: expected template result");
      if (result.kind !== "template") throw new Error("unreachable");
      assert(
        result.images.includes("banner") && result.images.includes("extra"),
        "edit merge: existing and new images merged",
      );
      assertEqual(result.images.length, 2, "edit merge: merged count");
      assertEqual(result.images[0], "banner", "edit merge: existing image first");
    },
  },
  {
    name: "visual check: keep_template returns kept",
    run: async () => {
      const { caller, requests } = scriptedCaller([
        functionCallResponse("keep_template", {}, "resp-vc-keep"),
      ]);
      const budget = new MemoryBudget();
      const result = await runVisualCheckTurn({
        source: classicSource,
        paper: "letter",
        images: [],
        referenceImage: "data:image/jpeg;BASE64,ref",
        renderImage: "data:image/png;BASE64,slip",
        message: "Make the header blue",
        shop,
        caller,
        budget,
      });
      assertEqual(result.kind, "kept", "visual keep: expected kept result");
      assertEqual(requests.length, 1, "visual keep: one model call");
      assertEqual(
        requests[0]?.maxOutputTokens,
        8000,
        "visual keep: max_output_tokens 8000",
      );
      const firstInput = requests[0]?.input[0];
      assert(firstInput?.type === "message", "visual keep: first input is a message");
      if (firstInput?.type === "message" && Array.isArray(firstInput.content)) {
        const imageParts = firstInput.content.filter(
          (p) => p.type === "input_image",
        );
        assertEqual(imageParts.length, 2, "visual keep: two input_image parts");
        const textParts = firstInput.content.filter(
          (p): p is { type: "input_text"; text: string } => p.type === "input_text",
        );
        const allText = textParts.map((p) => p.text).join("\n");
        assert(allText.includes("Template source:"), "visual keep: input names template source");
        assert(allText.includes(classicSource), "visual keep: input contains the template source");
        assert(allText.includes("Paper: letter"), "visual keep: input names the paper");
        assert(
          allText.includes("Seller's message: Make the header blue"),
          "visual keep: input carries the seller message",
        );
        assert(allText.includes("Reference:"), "visual keep: input labels the reference");
        assert(allText.includes("Your slip:"), "visual keep: input labels the render");
        const urls = imageParts.map((p) =>
          p.type === "input_image" ? p.image_url : "",
        );
        assert(urls.includes("data:image/jpeg;BASE64,ref"), "visual keep: reference image sent");
        assert(urls.includes("data:image/png;BASE64,slip"), "visual keep: render image sent");
      } else {
        throw new Error("visual keep: input content should be a parts array");
      }
      assertEqual(budget.settleCount, 1, "visual keep: budget settled once");
    },
  },
  {
    name: "visual check: valid edit returns edited template",
    run: async () => {
      const { caller } = scriptedCaller([
        functionCallResponse(
          "edit_template",
          {
            edits: [{ find: "Thank you", replace: "Thanks so much" }],
            summary: "Matched the reference closer",
          },
          "resp-vc-edit",
        ),
      ]);
      const budget = new MemoryBudget();
      const result = await runVisualCheckTurn({
        source: classicSource,
        paper: "letter",
        images: [],
        referenceImage: "data:image/jpeg;BASE64,ref",
        renderImage: "data:image/png;BASE64,slip",
        shop,
        caller,
        budget,
      });
      assertEqual(result.kind, "template", "visual edit: expected template result");
      if (result.kind !== "template") throw new Error("unreachable");
      assert(result.source.includes("Thanks so much"), "visual edit: replacement applied");
      assert(!result.source.includes("Thank you"), "visual edit: old text gone");
      assertEqual(result.summary, "Matched the reference closer", "visual edit: summary");
      assertEqual(budget.settleCount, 1, "visual edit: budget settled once");
    },
  },
  {
    name: "visual check: edit adding new image with and without declaration",
    run: async () => {
      const edits = [
        {
          find: "Thank you",
          replace: 'Thanks so much <img src="{{ assets.stamp }}">',
        },
      ];
      {
        const { caller } = scriptedCaller([
          functionCallResponse(
            "edit_template",
            {
              edits,
              summary: "Added the stamp image",
              images: [{ name: "stamp", description: "A stamp" }],
            },
            "resp-vc-stamp",
          ),
        ]);
        const budget = new MemoryBudget();
        const result = await runVisualCheckTurn({
          source: classicSource,
          paper: "letter",
          images: ["banner"],
          referenceImage: "data:image/jpeg;BASE64,ref",
          renderImage: "data:image/png;BASE64,slip",
          shop,
          caller,
          budget,
        });
        assertEqual(result.kind, "template", "visual stamp: expected template result");
        if (result.kind !== "template") throw new Error("unreachable");
        assert(result.source.includes('{{ assets.stamp }}'), "visual stamp: stamp asset applied");
        assert(result.images.includes("banner"), "visual stamp: existing image retained");
        assert(result.images.includes("stamp"), "visual stamp: new image returned");
        assertEqual(result.images.length, 2, "visual stamp: merged count");
        assertEqual(result.images[0], "banner", "visual stamp: existing image first");
      }
      {
        const badArgs = { edits, summary: "Added the stamp image" };
        const { caller, requests } = scriptedCaller([
          functionCallResponse("edit_template", badArgs, "resp-vc-undeclared-1", "call-vc-undeclared-1"),
          functionCallResponse("edit_template", badArgs, "resp-vc-undeclared-2", "call-vc-undeclared-2"),
          functionCallResponse("edit_template", badArgs, "resp-vc-undeclared-3", "call-vc-undeclared-3"),
        ]);
        const budget = new MemoryBudget();
        const result = await runVisualCheckTurn({
          source: classicSource,
          paper: "letter",
          images: ["banner"],
          referenceImage: "data:image/jpeg;BASE64,ref",
          renderImage: "data:image/png;BASE64,slip",
          shop,
          caller,
          budget,
        });
        assertEqual(result.kind, "error", "visual undeclared stamp: expected error result");
        assertEqual(requests.length, 3, "visual undeclared stamp: retried three attempts");
        assertEqual(budget.settleCount, 3, "visual undeclared stamp: budget settled each time");
      }
    },
  },
  {
    name: "visual check: invalid edit three times returns error",
    run: async () => {
      const badArgs = {
        edits: [{ find: "{{ shop.name }}", replace: "{{ order.not_a_field }}" }],
        summary: "bad",
      };
      const { caller, requests } = scriptedCaller([
        functionCallResponse("edit_template", badArgs, "resp-vc-bad-1", "call-vc-bad-1"),
        functionCallResponse("edit_template", badArgs, "resp-vc-bad-2", "call-vc-bad-2"),
        functionCallResponse("edit_template", badArgs, "resp-vc-bad-3", "call-vc-bad-3"),
      ]);
      const budget = new MemoryBudget();
      const result = await runVisualCheckTurn({
        source: classicSource,
        paper: "letter",
        images: [],
        referenceImage: "data:image/jpeg;BASE64,ref",
        renderImage: "data:image/png;BASE64,slip",
        shop,
        caller,
        budget,
      });
      assertEqual(result.kind, "error", "visual invalid edit: expected error result");
      assertEqual(requests.length, 3, "visual invalid edit: three attempts");
      assertEqual(budget.settleCount, 3, "visual invalid edit: budget settled each time");
      assert(budget.reserved === 0, "visual invalid edit: reservations released");
    },
  },
  {
    name: "chain: follow-up request shape",
    run: async () => {
      const { caller, requests } = scriptedCaller([
        functionCallResponse(
          "edit_template",
          {
            edits: [{ find: "Thank you", replace: "Thanks so much" }],
            summary: "done",
          },
          "resp-follow",
          "call-follow",
        ),
      ]);
      const budget = new MemoryBudget();
      const result = await runEditTurn({
        template,
        shop,
        request: "Remove it",
        chain: { responseId: "resp-prev", callId: "call-prev", tool: "ask_clarification", storedBytes: 1234 },
        caller,
        budget,
        sleep: async () => {},
      });
      assertEqual(result.kind, "template", "chained: expected template");
      assertEqual(requests.length, 1, "chained: one call");
      const req = requests[0]!;
      assertEqual(req.previousResponseId, "resp-prev", "chained: previous_response_id");
      assertEqual(req.instructions, EDIT_INSTRUCTIONS, "chained: instructions present");
      assert(req.tools.length > 0, "chained: tools present");
      const body = buildRequestBody(req);
      assertEqual(body.model, "muse-ember-1.0", "chained: model");
      assertEqual(body.tool_choice, "auto", "chained: tool_choice auto");
      assertEqual(body.parallel_tool_calls, false, "chained: parallel false");
      assertEqual((body.reasoning as { effort?: unknown }).effort, "low", "chained: reasoning low");
      assertEqual(body.max_output_tokens, 4000, "chained: max tokens 4000");
      assertEqual(body.store, true, "chained: store true");
      assertEqual(body.prompt_cache_key, EDIT_PROMPT_CACHE_KEY, "chained: prompt_cache_key");
      assertEqual(body.previous_response_id, "resp-prev", "chained: body prev id");
      const input = req.input;
      assertEqual(input.length, 2, "chained: input has 2 items");
      const first = input[0];
      assert(first?.type === "function_call_output", "chained: first is function_call_output");
      if (first?.type === "function_call_output") {
        assertEqual(first.call_id, "call-prev", "chained: call_id");
        assertEqual(first.output, "Shown to the seller.", "chained: output text");
      }
      const second = input[1];
      assert(second?.type === "message", "chained: second is user message");
      if (second?.type === "message") {
        assertEqual(second.content, "Request: Remove it", "chained: Request text");
        assert(typeof second.content === "string" && !second.content.includes(template.source), "chained: template not resent");
        assert(typeof second.content === "string" && !second.content.includes("Item options in this shop:"), "chained: options line not resent");
      }
    },
  },
  {
    name: "chain: 400 retries then fresh fallback",
    run: async () => {
      const requests: EmberCallerRequest[] = [];
      let calls = 0;
      const caller: EmberCaller = async (req) => {
        requests.push(req);
        calls += 1;
        if (calls <= 3) throw new EmberHttpError(400, "bad request");
        return functionCallResponse(
          "edit_template",
          { edits: [{ find: "Thank you", replace: "Thanks" }], summary: "fresh worked" },
          "resp-fresh",
          "call-fresh",
        );
      };
      const budget = new MemoryBudget();
      const delays: number[] = [];
      const result = await runEditTurn({
        template,
        shop,
        request: "Remove it",
        chain: { responseId: "resp-prev", callId: "call-prev", tool: "ask_clarification", storedBytes: 100 },
        caller,
        budget,
        sleep: async (ms) => { delays.push(ms); },
      });
      assertEqual(result.kind, "template", "400 fallback: expected template via fresh");
      assertEqual(requests.length, 4, "400 fallback: 3 chained + 1 fresh call");
      assertEqual(delays.length, 2, "400 fallback: two sleeps");
      assertEqual(delays[0], 500, "400 fallback: first delay 500");
      assertEqual(delays[1], 1000, "400 fallback: second delay 1000");
      assertEqual(requests[0]?.previousResponseId, "resp-prev", "400 fallback: chained prev id");
      assertEqual(requests[3]?.previousResponseId, undefined, "400 fallback: fresh has no prev id");
      const freshInput = requests[3]?.input[0];
      assert(freshInput?.type === "message", "400 fallback: fresh is message");
      if (freshInput?.type === "message") {
        assertEqual(typeof freshInput.content, "string", "400 fallback: fresh content string");
        if (typeof freshInput.content === "string") {
          assert(freshInput.content.includes(template.source), "400 fallback: template resent on fresh");
          assert(freshInput.content.includes("Item options in this shop:"), "400 fallback: options line resent on fresh");
        }
      }
    },
  },
  {
    name: "chain: 404 fresh fallback",
    run: async () => {
      const requests: EmberCallerRequest[] = [];
      let calls = 0;
      const caller: EmberCaller = async (req) => {
        requests.push(req);
        calls += 1;
        if (calls === 1) throw new EmberHttpError(404, "not found");
        return functionCallResponse(
          "edit_template",
          { edits: [{ find: "Thank you", replace: "Thanks" }], summary: "fresh worked" },
          "resp-fresh",
          "call-fresh",
        );
      };
      const budget = new MemoryBudget();
      const result = await runEditTurn({
        template,
        shop,
        request: "Remove it",
        chain: { responseId: "resp-missing", callId: "call-missing", tool: "reply", storedBytes: 100 },
        caller,
        budget,
        sleep: async () => {},
      });
      assertEqual(result.kind, "template", "404 fallback: expected template via fresh");
      assertEqual(requests.length, 2, "404 fallback: chained + fresh call");
      assertEqual(requests[0]?.previousResponseId, "resp-missing", "404 fallback: chained prev id");
      assertEqual(requests[1]?.previousResponseId, undefined, "404 fallback: fresh no prev id");
    },
  },
  {
    name: "chain: chain info returned after ask_clarification",
    run: async () => {
      const { caller } = scriptedCaller([
        functionCallResponse(
          "ask_clarification",
          { question: "Which header style?", options: ["Big", "Small"] },
          "resp-clarify",
          "call-clarify",
        ),
      ]);
      const budget = new MemoryBudget();
      const result = await runEditTurn({
        template,
        shop,
        request: "Change the header",
        caller,
        budget,
      });
      assertEqual(result.kind, "clarification", "chain clarify: expected clarification");
      if (result.kind !== "clarification") throw new Error("unreachable");
      assertEqual(result.chain.responseId, "resp-clarify", "chain clarify: responseId");
      assertEqual(result.chain.callId, "call-clarify", "chain clarify: callId");
      assertEqual(result.chain.tool, "ask_clarification", "chain clarify: tool");
      assert(result.chain.storedBytes > 0, "chain clarify: storedBytes positive");
    },
  },
  {
    name: "filter in for tag is rejected with actionable message",
    run: () => {
      const badSource = classicSource.replace(
        "{% for item in order.lineItems %}",
        "{% for item in order.lineItems | sort: 'sku' | reverse %}",
      );
      assert(
        badSource.includes("{% for item in order.lineItems | sort: 'sku' | reverse %}"),
        "filtered for: fixture should contain the filtered for tag",
      );
      const result = validateTemplate(badSource, shop);
      assert(!result.ok, "filtered for: template should be rejected");
      if (!result.ok) {
        assert(
          result.error.includes('"{% for item in order.lineItems | sort: \'sku\' | reverse %}"'),
          `filtered for: error should quote the offending tag (got ${result.error})`,
        );
        assert(
          result.error.includes("Filters inside a for tag are ignored by this Liquid engine"),
          "filtered for: error should explain filters are ignored",
        );
        assert(
          result.error.includes("{% assign items = order.lineItems | sort: 'sku' %}"),
          "filtered for: error should suggest the assign form",
        );
        assert(
          result.error.includes("{% for item in items %}"),
          "filtered for: error should suggest looping over the assigned list",
        );
      }
    },
  },
  {
    name: "whitespace-control filtered for tag is rejected",
    run: () => {
      const badSource = classicSource.replace(
        "{% for item in order.lineItems %}",
        "{%- for item in order.lineItems | sort: 'sku' -%}",
      );
      const result = validateTemplate(badSource, shop);
      assert(!result.ok, "whitespace-control filtered for: template should be rejected");
      if (!result.ok) {
        assert(
          result.error.includes("{%- for item in order.lineItems | sort: 'sku' -%}"),
          "whitespace-control filtered for: error should quote the offending tag",
        );
      }
      const tablerowSource = classicSource.replace(
        "{% for item in order.lineItems %}",
        "{% tablerow item in order.lineItems | sort: 'sku' %}",
      );
      const tablerowResult = validateTemplate(tablerowSource, shop);
      assert(!tablerowResult.ok, "filtered tablerow: template should be rejected");
      if (!tablerowResult.ok) {
        assert(
          tablerowResult.error.includes("Filters inside a tablerow tag are ignored"),
          "filtered tablerow: error should name the tablerow tag",
        );
      }
    },
  },
  {
    name: "assign-then-loop form passes validation",
    run: () => {
      const goodSource = classicSource.replace(
        "{% for item in order.lineItems %}",
        "{% assign items = order.lineItems | sort: 'sku' | reverse %}{% for item in items %}",
      );
      assert(
        goodSource.includes("{% assign items = order.lineItems | sort: 'sku' | reverse %}{% for item in items %}"),
        "assign form: fixture should contain the assign-then-loop form",
      );
      const result = validateTemplate(goodSource, shop);
      assert(result.ok, "assign form: template should validate");
    },
  },
  {
    name: "edit turn: filtered for rejected, assign retry succeeds on 2nd attempt",
    run: async () => {
      const { caller, requests } = scriptedCaller([
        functionCallResponse(
          "edit_template",
          {
            edits: [
              {
                find: "{% for item in order.lineItems %}",
                replace: "{% for item in order.lineItems | sort: 'sku' %}",
              },
            ],
            summary: "filtered for",
          },
          "resp-filter-bad",
          "call-filter-bad",
        ),
        functionCallResponse(
          "edit_template",
          {
            edits: [
              {
                find: "{% for item in order.lineItems %}",
                replace:
                  "{% assign items = order.lineItems | sort: 'sku' %}{% for item in items %}",
              },
            ],
            summary: "assign then loop",
          },
          "resp-filter-good",
          "call-filter-good",
        ),
      ]);
      const budget = new MemoryBudget();
      const result = await runEditTurn({
        template,
        shop,
        request: "Sort the items by SKU",
        caller,
        budget,
      });
      const { source } = await expectTemplateResult(result, "filtered for retry");
      assert(
        source.includes("{% assign items = order.lineItems | sort: 'sku' %}{% for item in items %}"),
        "filtered for retry: assign form applied on second attempt",
      );
      assertEqual(requests.length, 2, "filtered for retry: two model calls");
      assertEqual(
        requests[1]?.previousResponseId,
        "resp-filter-bad",
        "filtered for retry: second call chains previous_response_id",
      );
      const feedbackInput = requests[1]?.input[0];
      assert(
        feedbackInput?.type === "function_call_output",
        "filtered for retry: second call sends a function_call_output",
      );
      if (feedbackInput?.type === "function_call_output") {
        assert(
          feedbackInput.output.includes("Filters inside a for tag are ignored"),
          "filtered for retry: feedback explains filters are ignored",
        );
        assert(
          feedbackInput.output.includes('"{% for item in order.lineItems | sort: \'sku\' %}"'),
          "filtered for retry: feedback quotes the offending tag",
        );
      }
      assertEqual(budget.settleCount, 2, "filtered for retry: budget settled on both attempts");
    },
  },
  {
    name: "applyEdits basics",
    run: () => {
      const zero = applyEdits("hello world", [{ find: "absent", replace: "x" }]);
      assert(!zero.ok, "applyEdits: 0 matches should fail");
      if (!zero.ok) {
        assert(zero.error.includes("0 times"), "applyEdits: error names 0 matches");
        assert(zero.error.includes("Edit 1"), "applyEdits: error names the edit");
      }

      const two = applyEdits("a b a b", [{ find: "a", replace: "x" }]);
      assert(!two.ok, "applyEdits: 2 matches should fail");
      if (!two.ok) {
        assert(two.error.includes("2 times"), "applyEdits: error names 2 matches");
      }

      const ordered = applyEdits("hello", [
        { find: "hello", replace: "hello brave" },
        { find: "brave", replace: "new" },
      ]);
      assert(ordered.ok, "applyEdits: sequential edits should succeed");
      if (ordered.ok) {
        assertEqual(
          ordered.source,
          "hello new",
          "applyEdits: later find sees earlier replacement",
        );
      }

      const empty = applyEdits("abc", [{ find: "", replace: "x" }]);
      assert(!empty.ok, "applyEdits: empty find should fail");
    },
  },
  {
    name: "edit turn: item options line lists shop's real option names",
    run: async () => {
      const expectedByShop: Record<string, string> = {
        "aurora-maple-works":
          "Item options in this shop: Size (e.g. 12oz, One Size, Large), Color (e.g. Glazed Blue, Natural, Walnut)",
        "peel-and-stick-studio":
          "Item options in this shop: Size (e.g. 3in, 4x6in Sheet, Pack of 12), Finish (e.g. Matte, Glossy, Waterproof)",
        "juniper-grove-coffee":
          "Item options in this shop: Roast (e.g. Medium, Dark, Assorted), Size (e.g. 12oz, 4x12oz)",
      };
      assertEqual(shops.length, 3, "item options: expected three shops");
      for (const shop of shops) {
        const { caller, requests } = scriptedCaller([
          functionCallResponse(
            "edit_template",
            { edits: [{ find: "Thank you", replace: "Thanks" }], summary: "ok" },
            `resp-options-${shop.id}`,
          ),
        ]);
        const budget = new MemoryBudget();
        const result = await runEditTurn({
          template,
          shop,
          request: "Warm it up",
          caller,
          budget,
        });
        assertEqual(result.kind, "template", `item options ${shop.id}: expected template`);
        const firstInput = requests[0]?.input[0];
        assert(firstInput?.type === "message", `item options ${shop.id}: first input is message`);
        if (firstInput?.type === "message" && typeof firstInput.content === "string") {
          const content = firstInput.content;
          const expected = expectedByShop[shop.id];
          assert(expected !== undefined, `item options ${shop.id}: no expectation`);
          assert(
            content.includes(expected!),
            `item options ${shop.id}: expected line "${expected}" in message (got ${JSON.stringify(content.slice(0, 300))})`,
          );
          const paperIndex = content.indexOf(`Paper: ${template.paper}`);
          const optionsIndex = content.indexOf("Item options in this shop:");
          const sourceIndex = content.indexOf("Template source:");
          assert(
            paperIndex !== -1 && optionsIndex > paperIndex && sourceIndex > optionsIndex,
            `item options ${shop.id}: line sits after paper and before template source`,
          );
        } else {
          throw new Error(`item options ${shop.id}: first message content should be a string`);
        }
      }
    },
  },
];

for (const testCase of cases) {
  try {
    await testCase.run();
    console.log(`PASS: ${testCase.name}`);
  } catch (err) {
    failures += 1;
    console.log(`FAIL: ${testCase.name} - ${err instanceof Error ? err.message : String(err)}`);
  }
}

if (failures > 0) {
  process.exit(1);
}
