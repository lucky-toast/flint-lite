import { applyEdits } from "../src/core/applyEdits";
import { shop } from "../src/core/data/shop";
import { classicSource, templates } from "../src/core/data/templates";
import type {
  EmberCaller,
  EmberCallerRequest,
  EmberResponse,
} from "../src/core/ember";
import { runEditTurn, type TurnBudget, type TurnResult } from "../src/core/turn";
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
