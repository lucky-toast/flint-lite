// Live eval harness for Flint Lite against Muse Ember.
//   tsx evals/run.ts --dry-run
//   tsx evals/run.ts --runs=1 --junk-runs=1          (smoke test)
//   tsx evals/run.ts                                 (full run)
// Reuses the app's own code: prompts, tools, Ember request building
// (buildRequestBody / createEmberCaller + token constants from ember.ts),
// turn functions, liquid validation, shop data and templates. No hand
// copies of prompts or tools.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { createEmberCaller } from "../src/core/ember";
import {
  EDIT_PROMPT_CACHE_KEY,
  MAX_OUTPUT_TOKENS,
  REFERENCE_MAX_OUTPUT_TOKENS,
  VISUAL_CHECK_MAX_OUTPUT_TOKENS,
  buildRequestBody,
} from "../src/core/ember";
import { EDIT_INSTRUCTIONS, REFERENCE_INSTRUCTIONS } from "../src/core/prompts";
import { buildEditTools, buildReferenceTools } from "../src/core/tools";
import {
  runEditTurn,
  runReferenceTurn,
  runVisualCheckTurn,
} from "../src/core/turn";
import { shop } from "../src/core/data/shop";
import { templates } from "../src/core/data/templates";
import type { Template } from "../src/core/types";
import {
  Logger,
  SharedBudget,
  fmtMs,
  fmtUsd,
  loadEnv,
  median,
  runPool,
  type ImageRegistry,
} from "./lib";
import { getSequences, type Adjustment } from "./sequences";
import { runCheck } from "./checks";
import { closeLayoutBrowser, runLayoutCheck } from "./layout";
import { discoverJunk, discoverReferences, generateBlankPngs } from "./junk";
import {
  closeDownscaler,
  downscaleImage,
  isOverWorkerLimit,
  sentBodyBytes,
} from "./downscale";

const ROOT = join(import.meta.dirname, "..");
const RESULTS_ROOT = join(import.meta.dirname, "results");
const INPUTS_DIR = join(import.meta.dirname, "inputs");

type Args = {
  runs: number;
  buildRuns: number;
  junkRuns: number;
  only: "all" | "edits" | "builds" | "junk";
  dryRun: boolean;
  concurrency: number;
  spendCap: number;
  tryAgain: boolean;
};

function errorDetailFrom(err: unknown): string {
  const text = err instanceof Error ? (err.stack ?? err.message) : String(err);
  return text.split(/\r?\n/)[0] ?? "";
}

function parseArgs(argv: string[]): Args {
  const args: Args = {
    runs: 25,
    buildRuns: 10,
    junkRuns: 3,
    only: "all",
    dryRun: false,
    concurrency: 6,
    spendCap: 1.0,
    tryAgain: true,
  };
  let runsGiven = false;
  let buildRunsGiven = false;
  for (const arg of argv) {
    const [key, value] = arg.split("=");
    switch (key) {
      case "--runs":
        args.runs = Number(value);
        runsGiven = true;
        break;
      case "--build-runs":
        args.buildRuns = Number(value);
        buildRunsGiven = true;
        break;
      case "--junk-runs":
        args.junkRuns = Number(value);
        break;
      case "--only":
        if (value === "edits" || value === "builds" || value === "junk") {
          args.only = value;
        }
        break;
      case "--dry-run":
        args.dryRun = true;
        break;
      case "--concurrency":
        args.concurrency = Number(value);
        break;
      case "--spend-cap":
        args.spendCap = Number(value);
        break;
      case "--no-try-again":
        args.tryAgain = false;
        break;
      default:
        break;
    }
  }
  if (runsGiven && !buildRunsGiven) args.buildRuns = args.runs;
  return args;
}

function templateById(id: string): Template {
  const t = templates.find((x) => x.id === id);
  if (!t) throw new Error(`unknown template ${id}`);
  return t;
}

function timestamp(): string {
  return new Date().toISOString().replace(/[:.]/g, "-").replace("T", "-").slice(0, 19);
}

// First edit input, built the same way turn.ts builds it (Paper + template
// source + user request, plus the retry hint when tryAgain). Used only for
// --dry-run printing; live runs go through runEditTurn.
function dryEditRequestBody(template: Template, request: string) {
  const parts = [
    `Paper: ${template.paper}`,
    "Template source:",
    template.source,
    "User request:",
    request,
  ];
  return buildRequestBody({
    instructions: EDIT_INSTRUCTIONS,
    input: [{ type: "message", role: "user", content: parts.join("\n") }],
    tools: buildEditTools(),
    maxOutputTokens: MAX_OUTPUT_TOKENS,
    promptCacheKey: EDIT_PROMPT_CACHE_KEY,
  });
}

function dryReferenceRequestBody(
  imageUrl: string,
  paper: "letter" | "4x6",
  message: string,
) {
  const parts = [`Paper: ${paper}`];
  if (message) parts.push(`Seller's message: ${message}`);
  return buildRequestBody({
    instructions: REFERENCE_INSTRUCTIONS,
    input: [
      {
        type: "message",
        role: "user",
        content: [
          { type: "input_text", text: parts.join("\n") },
          { type: "input_image", image_url: imageUrl },
        ],
      },
    ],
    tools: buildReferenceTools(),
    maxOutputTokens: REFERENCE_MAX_OUTPUT_TOKENS,
  });
}

function printJson(value: unknown): string {
  return JSON.stringify(value, null, 2);
}

async function printDryRun(args: Args, dir: string, adjustments: Adjustment[]): Promise<void> {
  const lines: string[] = [];
  const { sequences } = getSequences(shop);
  const registry: ImageRegistry = new Map();
  const log = (s: string) => {
    console.log(s);
    lines.push(s);
  };

  log("=== Flint Lite live eval harness — DRY RUN (no Ember calls) ===");
  log(
    `Token settings imported from src/core/ember.ts: MAX_OUTPUT_TOKENS=${MAX_OUTPUT_TOKENS}, REFERENCE_MAX_OUTPUT_TOKENS=${REFERENCE_MAX_OUTPUT_TOKENS}, VISUAL_CHECK_MAX_OUTPUT_TOKENS=${VISUAL_CHECK_MAX_OUTPUT_TOKENS}`,
  );
  log(
    `Flags: --runs=${args.runs} --build-runs=${args.buildRuns} --junk-runs=${args.junkRuns} --only=${args.only} --concurrency=${args.concurrency} --spend-cap=$${args.spendCap} --try-again=${args.tryAgain}`,
  );
  log(`<OPTION> resolves to "${"Color"}" (see sequences.ts resolveOptions); <OTHER> to "Size" — most distinct values across the 3 orders.`);
  log(
    "Wording adjustments (also in evals/README.md): " +
      adjustments.map((a) => `${a.sequence} step ${a.step}`).join("; "),
  );
  log("");

  // 1) One edit step's full request, with the template.
  const seq = sequences.find((s) => s.id === "P1-demo")!;
  const template = templateById(seq.templateId);
  const step = seq.steps[0]!;
  log("--- 1. EDIT request (P1-demo step 1: Sort items by SKU) ---");
  log(printJson(dryEditRequestBody(template, step.text)));
  log(`Difficulty: ${step.difficulty}. Step check: ${step.check}.`);
  log("");

  // 2) One build request, or a clear note when inputs/ has no references.
  const refs = discoverReferences(INPUTS_DIR);
  log("--- 2. BUILD request ---");
  if (refs.length === 0) {
    log("No reference images found in evals/inputs/ (excluding bad-* files).");
    log(
      "The build run would send: instructions=REFERENCE_INSTRUCTIONS (src/core/prompts.ts), tools=buildReferenceTools() [create_template, reject_reference], max_output_tokens=12000 (REFERENCE_MAX_OUTPUT_TOKENS), input=[Paper, optional seller message, reference image].",
    );
    log("What it would send, for a 400x300 placeholder image:");
    const blank = generateBlankPngs(INPUTS_DIR)[0]!;
    const downscaled = await downscaleImage(blank);
    const dataUrl = downscaled.dataUrl;
    registry.set(dataUrl, { file: "bad-blank-white.png (generated blank)", bytes: downscaled.sentBytes });
    const body = dryReferenceRequestBody(dataUrl, "letter", "");
    log(printJson(JSON.parse(JSON.stringify(body, (k, v) => (k === "image_url" ? "(image data URL stripped for display; see file name + size)" : v)))));
    log(`Image the app would receive: file bad-blank-white.png, ${downscaled.originalBytes} bytes original, ${downscaled.sentBytes} bytes sent (downscaled JPEG; body ${sentBodyBytes(body)} bytes).`);
  } else {
    const ref = refs[0]!;
    const downscaled = await downscaleImage(ref.path);
    const dataUrl = downscaled.dataUrl;
    registry.set(dataUrl, { file: ref.name, bytes: downscaled.sentBytes });
    log(`First reference found: ${ref.name} (paper: ${ref.paper}).`);
    const body = dryReferenceRequestBody(dataUrl, ref.paper, "");
    log(printJson(JSON.parse(JSON.stringify(body, (k, v) => (k === "image_url" ? "(image data URL stripped for display)" : v)))));
    log(`Image the app would receive: file ${ref.name}, ${downscaled.originalBytes} bytes original, ${downscaled.sentBytes} bytes sent (downscaled JPEG; body ${sentBodyBytes(body)} bytes).`);
  }
  log("");

  // 3) One junk request with a generated blank image; image shown as
  //    file name and size only.
  log("--- 3. JUNK request (generated blank image) ---");
  const junk = discoverJunk(INPUTS_DIR);
  const blankFile = junk.find((j) => j.name.startsWith("bad-blank-")) ?? generatedJunkFallback();
  const downscaled = await downscaleImage(blankFile.path);
  const blankBytes = downscaled.sentBytes;
  log(`File: ${blankFile.name} (${downscaled.originalBytes} bytes original, ${blankBytes} bytes sent downscaled). Rejected when Flint answers reject_reference.`);
  const junkBody = dryReferenceRequestBody(downscaled.dataUrl, "letter", "");
  log(printJson(JSON.parse(JSON.stringify(junkBody, (k, v) =>
    k === "image_url" ? { imageFile: blankFile.name, imageBytes: blankBytes, dataUrl: "[stripped]" } : v,
  ))));
  const junkSanitized = JSON.parse(
    JSON.stringify(junkBody, (k, v) =>
      k === "image_url" ? { imageFile: blankFile.name, imageBytes: blankBytes, dataUrl: "[stripped]" } : v,
    ),
  );
  const junkRegistry: ImageRegistry = new Map();
  void junkRegistry;
  log("Logged shape (image data stripped): " + printJson(junkSanitized));
  log("");
  log("Dry run complete. No Ember calls made. Commands:");
  log("  Smoke test: npx tsx evals/run.ts --runs=1 --junk-runs=1");
  log("  Full run:   npx tsx evals/run.ts");
  log("");

  writeFileSync(join(dir, "dryrun.txt"), lines.join("\n") + "\n");
  writeFileSync(
    join(dir, "config.json"),
    JSON.stringify({ mode: "dry-run", ...args, adjustments }, null, 2) + "\n",
  );
  console.log(`Dry-run log + config written to ${dir}`);
}

function generatedJunkFallback() {
  const [first] = discoverJunk(INPUTS_DIR);
  if (!first) throw new Error("could not generate a blank junk image");
  return first;
}

type FailedStep = {
  sequence: string;
  runIndex: number;
  step: number;
  templateId: string;
  text: string;
  check: string;
  startSource: string;
  images: string[];
};

async function main(): Promise<void> {
  const args = parseArgs(process.argv.slice(2));
  const { sequences, adjustments } = getSequences(shop);
  const mode = args.dryRun ? "dry" : "live";
  const dir = join(RESULTS_ROOT, `${mode}-${timestamp()}`);
  mkdirSync(dir, { recursive: true });

  writeFileSync(
    join(dir, "config.json"),
    JSON.stringify(
      {
        mode,
        ...args,
        tokens: {
          MAX_OUTPUT_TOKENS,
          REFERENCE_MAX_OUTPUT_TOKENS,
          VISUAL_CHECK_MAX_OUTPUT_TOKENS,
        },
        sequences: sequences.map((s) => ({
          id: s.id,
          template: s.templateId,
          steps: s.steps.map((x) => x.text),
        })),
        adjustments,
        inputs: {
          references: discoverReferences(INPUTS_DIR).map((r) => r.name),
          junk: discoverJunk(INPUTS_DIR).map((j) => j.name),
        },
      },
      null,
      2,
    ) + "\n",
  );

  if (args.dryRun) {
    await printDryRun(args, dir, adjustments);
    await closeDownscaler();
    return;
  }

  const env = loadEnv(ROOT);
  const registry: ImageRegistry = new Map();
  const baseCaller = createEmberCaller(env.baseUrl, env.apiKey);
  const logger = new Logger(dir, registry, baseCaller);
  const budget = new SharedBudget(args.spendCap);
  const failedSteps: FailedStep[] = [];
  const stopped = () => budget.exhausted;

  // --- Edits: each (sequence, run) is an independent task; steps inside a
  // sequence run strictly in order from the previous step's template.
  const editTasks: (() => Promise<void>)[] = [];
  if (args.only === "all" || args.only === "edits") {
    for (const seq of sequences) {
      for (let runIndex = 1; runIndex <= args.runs; runIndex++) {
        editTasks.push(async () => {
          let current = templateById(seq.templateId);
          let images: string[] = [];
          const priorPassed: { check: string; step: number }[] = [];
          const runStarted = Date.now();
          let runPassed = true;
          let runErrorDetail: string | null = null;
          let runLayoutOk: boolean | null = null;
          let runLayoutReason: string | null = null;
          for (let stepIdx = 0; stepIdx < seq.steps.length; stepIdx++) {
            const step = seq.steps[stepIdx]!;
            const startSource = current.source;
            const startImages = [...images];
            const t0 = Date.now();
            const { caller, callsThisTurn } = logger.callerFor({
              kind: "edit",
              sequence: seq.id,
              run: runIndex,
              step: stepIdx + 1,
            });
            let outcome = "error";
            let summary = "";
            let errorDetail: string | null = null;
            const result = await runEditTurn({
              template: current,
              shop,
              request: step.text,
              images,
              caller,
              budget,
              logError: (err) => {
                errorDetail = errorDetailFrom(err);
                runErrorDetail ??= errorDetail;
              },
            });
            if (result.kind === "template") {
              outcome = "template";
              summary = result.summary;
              current = { ...current, source: result.source };
              images = result.images;
            } else if (result.kind === "clarification") {
              outcome = "clarification";
              summary = result.question;
            } else if (result.kind === "reply") {
              outcome = "reply";
              summary = result.message;
            } else if (result.kind === "rejected") {
              outcome = "rejected";
              summary = result.reason;
            } else {
              outcome = "error";
              summary = result.message;
            }
            const attempts = callsThisTurn();
            let passed = outcome === "template";
            let checkReason = "edit not accepted";
            let layoutOk: boolean | null = null;
            let layoutReason: string | null = null;
            if (outcome === "template") {
              const check = await runCheck(step.check, current.source, shop, images);
              checkReason = check.reason;
              passed = check.ok;
              if (check.ok) {
                // An edit that breaks an earlier passed step is a failure.
                for (const prior of priorPassed) {
                  const again = await runCheck(prior.check, current.source, shop, images);
                  if (!again.ok) {
                    passed = false;
                    checkReason = `breaks step ${prior.step} (${again.reason})`;
                    break;
                  }
                }
              }
              // Layout check (no API calls): an accepted edit also passes
              // only when the slip still fits / stays on the page.
              const layout = await runLayoutCheck(
                current.source,
                startSource,
                templateById(seq.templateId).paper,
                images,
                shop,
              );
              layoutOk = layout.ok;
              layoutReason = layout.reason;
              if (!layout.ok) passed = false;
              if (passed) priorPassed.push({ check: step.check, step: stepIdx + 1 });
            }
            if (!passed) runPassed = false;
            if (layoutOk !== null) {
              if (layoutOk === false) {
                runLayoutOk = false;
                if (runLayoutReason === null) {
                  runLayoutReason = `step ${stepIdx + 1}: ${layoutReason}`;
                }
              } else if (runLayoutOk === null) {
                runLayoutOk = true;
                runLayoutReason = layoutReason;
              }
            }
            logger.appendJsonl("steps.jsonl", {
              kind: "edit-step",
              sequence: seq.id,
              template: seq.templateId,
              run: runIndex,
              step: stepIdx + 1,
              text: step.text,
              difficulty: step.difficulty,
              check: step.check,
              outcome,
              attempts,
              passed,
              checkReason,
              layoutOk,
              layoutReason,
              summary,
              errorDetail,
              durationMs: Date.now() - t0,
              templateAfter: current.source,
              imagesAfter: images,
            });
            if (!passed && outcome !== "error") {
              failedSteps.push({
                sequence: seq.id,
                runIndex,
                step: stepIdx + 1,
                templateId: seq.templateId,
                text: step.text,
                check: step.check,
                startSource,
                images: startImages,
              });
            }
          }
          logger.appendJsonl("runs.jsonl", {
            kind: "edit-run",
            sequence: seq.id,
            template: seq.templateId,
            run: runIndex,
            passed: runPassed,
            layoutOk: runLayoutOk,
            layoutReason: runLayoutReason,
            errorDetail: runErrorDetail,
            durationMs: Date.now() - runStarted,
          });
        });
      }
    }
  }

  // --- Builds: independent runs; the visual check runs after every
  // passing build exactly as the app does (it shipped in the app).
  const buildTasks: (() => Promise<void>)[] = [];
  if (args.only === "all" || args.only === "builds") {
    const refs = discoverReferences(INPUTS_DIR);
    for (const ref of refs) {
      for (let runIndex = 1; runIndex <= args.buildRuns; runIndex++) {
        buildTasks.push(async () => {
          const t0 = Date.now();
          const downscaled = await downscaleImage(ref.path);
          const dataUrl = downscaled.dataUrl;
          registry.set(dataUrl, {
            file: ref.name,
            bytes: downscaled.sentBytes,
          });
          const bodyBytes = sentBodyBytes(
            dryReferenceRequestBody(dataUrl, ref.paper, ""),
          );
          if (isOverWorkerLimit(bodyBytes)) {
            logger.appendJsonl("runs.jsonl", {
              kind: "build-run",
              ref: ref.name,
              paper: ref.paper,
              run: runIndex,
              outcome: "refused by the app's size limit",
              attempts: 0,
              passed: false,
              firstTry: false,
              layoutOk: null,
              layoutReason: null,
              layoutAfterOk: null,
              layoutAfterReason: null,
              visual: null,
              summary: "refused by the app's size limit",
              originalBytes: downscaled.originalBytes,
              sentBytes: downscaled.sentBytes,
              bodyBytes,
              durationMs: Date.now() - t0,
            });
            return;
          }
          const { caller, callsThisTurn } = logger.callerFor({
            kind: "build",
            ref: ref.name,
            run: runIndex,
          });
          let errorDetail: string | null = null;
          const result = await runReferenceTurn({
            shop,
            image: dataUrl,
            paper: ref.paper,
            caller,
            budget,
            logError: (err) => {
              errorDetail = errorDetailFrom(err);
            },
          });
          const attempts = callsThisTurn();
          let outcome = result.kind;
          let passed = result.kind === "template";
          let firstTry = attempts === 1 && passed;
          let visual: Record<string, unknown> | null = null;
          let layoutOk: boolean | null = null;
          let layoutReason: string | null = null;
          let layoutAfterOk: boolean | null = null;
          let layoutAfterReason: string | null = null;
          if (passed && result.kind === "template") {
            // Layout check (no API calls) before the visual check.
            const layout = await runLayoutCheck(
              result.source,
              null,
              ref.paper,
              result.images,
              shop,
            );
            layoutOk = layout.ok;
            layoutReason = layout.reason;
            const { renderSlipScreenshot } = await import("./visual");
            const renderImage = await renderSlipScreenshot(
              result.source,
              ref.paper,
              result.images,
              shop,
            );
            registry.set(renderImage, { file: "render.png (generated)", bytes: renderImage.length });
            const visualTurn = logger.callerFor({
              kind: "visual-check",
              ref: ref.name,
              run: runIndex,
            });
            const vc = await runVisualCheckTurn({
              source: result.source,
              paper: ref.paper,
              images: result.images,
              referenceImage: dataUrl,
              renderImage,
              shop,
              caller: visualTurn.caller,
              budget,
              logError: (err) => {
                errorDetail ??= errorDetailFrom(err);
              },
            });
            visual = { outcome: vc.kind, attempts: visualTurn.callsThisTurn() };
            if (vc.kind === "template") visual.source = vc.source;
            // Layout check again on the template the visual check returned
            // (edited or kept): an edit there can break the layout too.
            const finalSource = vc.kind === "template" ? vc.source : result.source;
            const finalImages = vc.kind === "template" ? vc.images : result.images;
            const afterLayout = await runLayoutCheck(
              finalSource,
              null,
              ref.paper,
              finalImages,
              shop,
            );
            layoutAfterOk = afterLayout.ok;
            layoutAfterReason = afterLayout.reason;
          }
          logger.appendJsonl("runs.jsonl", {
            kind: "build-run",
            ref: ref.name,
            paper: ref.paper,
            run: runIndex,
            outcome,
            attempts,
            passed,
            firstTry,
            layoutOk,
            layoutReason,
            layoutAfterOk,
            layoutAfterReason,
            visual,
            summary:
              result.kind === "template" ? result.summary : (result as { reason?: string; message?: string }).reason ?? (result as { message?: string }).message ?? "",
            errorDetail,
            durationMs: Date.now() - t0,
          });
        });
      }
    }
  }

  // --- Junk: each file runs --junk-runs times; pass = reject_reference.
  const junkTasks: (() => Promise<void>)[] = [];
  if (args.only === "all" || args.only === "junk") {
    const junkFiles = discoverJunk(INPUTS_DIR);
    for (const file of junkFiles) {
      for (let runIndex = 1; runIndex <= args.junkRuns; runIndex++) {
        junkTasks.push(async () => {
          const t0 = Date.now();
          const downscaled = await downscaleImage(file.path);
          const dataUrl = downscaled.dataUrl;
          registry.set(dataUrl, {
            file: file.name,
            bytes: downscaled.sentBytes,
          });
          const bodyBytes = sentBodyBytes(
            dryReferenceRequestBody(dataUrl, "letter", ""),
          );
          if (isOverWorkerLimit(bodyBytes)) {
            logger.appendJsonl("runs.jsonl", {
              kind: "junk-run",
              file: file.name,
              category: file.category,
              run: runIndex,
              outcome: "refused by the app's size limit",
              attempts: 0,
              passed: false,
              reason: "refused by the app's size limit",
              originalBytes: downscaled.originalBytes,
              sentBytes: downscaled.sentBytes,
              bodyBytes,
              durationMs: Date.now() - t0,
            });
            return;
          }
          const { caller, callsThisTurn } = logger.callerFor({
            kind: "junk",
            file: file.name,
            run: runIndex,
          });
          let errorDetail: string | null = null;
          const result = await runReferenceTurn({
            shop,
            image: dataUrl,
            paper: "letter",
            caller,
            budget,
            logError: (err) => {
              errorDetail = errorDetailFrom(err);
            },
          });
          logger.appendJsonl("runs.jsonl", {
            kind: "junk-run",
            file: file.name,
            category: file.category,
            run: runIndex,
            outcome: result.kind,
            attempts: callsThisTurn(),
            passed: result.kind === "rejected",
            reason:
              result.kind === "rejected"
                ? result.reason
                : (result as { message?: string }).message ?? "",
            errorDetail,
            durationMs: Date.now() - t0,
          });
        });
      }
    }
  }

  await runPool(editTasks, args.concurrency, stopped);
  await runPool(buildTasks, args.concurrency, stopped);
  await runPool(junkTasks, args.concurrency, stopped);
  await closeDownscaler();
  await closeLayoutBrowser();
  if (stopped()) {
    logger.appendJsonl("runs.jsonl", {
      kind: "note",
      note: `stopped starting new work at $${budget.spent.toFixed(4)} (cap $${args.spendCap})`,
    });
  }

  // --- Try again: each failed edit once more, same request + retry hint.
  if (args.tryAgain && failedSteps.length > 0 && !stopped()) {
    const retryTasks = failedSteps.map(
      (failed) => async () => {
        const template: Template = {
          ...templateById(failed.templateId),
          source: failed.startSource,
        };
        const t0 = Date.now();
        const { caller, callsThisTurn } = logger.callerFor({
          kind: "try-again",
          sequence: failed.sequence,
          run: failed.runIndex,
          step: failed.step,
        });
        let errorDetail: string | null = null;
        const result = await runEditTurn({
          template,
          shop,
          request: failed.text,
          tryAgain: true,
          images: failed.images,
          caller,
          budget,
          logError: (err) => {
            errorDetail = errorDetailFrom(err);
          },
        });
        let passed = result.kind === "template";
        let checkReason = result.kind === "template" ? "" : result.kind;
        let layoutOk: boolean | null = null;
        let layoutReason: string | null = null;
        if (result.kind === "template") {
          const check = await runCheck(
            failed.check,
            result.source,
            shop,
            result.images,
          );
          passed = check.ok;
          checkReason = check.reason;
          const layout = await runLayoutCheck(
            result.source,
            failed.startSource,
            templateById(failed.templateId).paper,
            result.images,
            shop,
          );
          layoutOk = layout.ok;
          layoutReason = layout.reason;
          if (!layout.ok) passed = false;
        }
        logger.appendJsonl("steps.jsonl", {
          kind: "try-again-step",
          sequence: failed.sequence,
          run: failed.runIndex,
          step: failed.step,
          text: failed.text,
          check: failed.check,
          outcome: result.kind,
          attempts: callsThisTurn(),
          passed,
          checkReason,
          layoutOk,
          layoutReason,
          errorDetail,
          durationMs: Date.now() - t0,
        });
      },
    );
    await runPool(retryTasks, args.concurrency, stopped);
  }

  // --- summary.md from the logged steps/runs/calls (recount.mjs recomputes it).
  const steps = readJsonl(join(dir, "steps.jsonl"));
  const runs = readJsonl(join(dir, "runs.jsonl"));
  const calls = readJsonl(join(dir, "calls.jsonl"));
  const summary = buildSummary(args, sequences, steps, runs, calls, logger);
  writeFileSync(join(dir, "summary.md"), summary);
  console.log(summary);
  console.log(`Results written to ${dir}`);
  console.log(
    `${logger.callCount} calls, total ${fmtUsd(logger.totalCost)} (cap ${fmtUsd(args.spendCap)}).`,
  );
}

function readJsonl(path: string): Record<string, unknown>[] {
  if (!existsSync(path)) return [];
  return readFileSync(path, "utf8")
    .split(/\r?\n/)
    .filter((l) => l.trim())
    .map((l) => JSON.parse(l) as Record<string, unknown>);
}

function buildSummary(
  args: Args,
  sequences: ReturnType<typeof getSequences>["sequences"],
  steps: Record<string, unknown>[],
  runs: Record<string, unknown>[],
  calls: Record<string, unknown>[],
  logger: Logger,
): string {
  const out: string[] = [];
  const editSteps = steps.filter((s) => s.kind === "edit-step");
  const trySteps = steps.filter((s) => s.kind === "try-again-step");
  const buildRuns = runs.filter((r) => r.kind === "build-run");
  const junkRuns = runs.filter((r) => r.kind === "junk-run");
  const totalCalls = logger.callCount;
  const total = logger.totalCost;
  // Per-group cost: sum of costUsd over calls logged with that group key.
  const costBy = (pred: (c: Record<string, unknown>) => boolean): number =>
    calls.filter(pred).reduce((n, c) => n + Number(c.costUsd ?? 0), 0);
  // Per-group call counts come from calls.jsonl itself, so the per-group
  // sums always add up to the totals (every call carries exactly one of
  // sequence / ref / file, including try-again and visual-check calls).
  const callsBy = (pred: (c: Record<string, unknown>) => boolean): number =>
    calls.filter(pred).length;

  out.push("# Eval summary");
  out.push("");
  out.push(
    `Mode: ${args.only}, runs: edits=${args.runs}, builds=${args.buildRuns}, junk=${args.junkRuns}, concurrency=${args.concurrency}, spend cap=$${args.spendCap}.`,
  );
  out.push("");
  out.push(
    `**Live runs against Muse Ember: ${totalCalls} calls, ${fmtUsd(total)} in total** (cost per 1,000 calls: ${totalCalls ? fmtUsd((total / totalCalls) * 1000) : "—"}).`,
  );
  out.push("");
  out.push(
    `Tokens: input ${logger.totalInput.toLocaleString()} (cached ${(logger.totalCached / Math.max(1, logger.totalInput) * 100).toFixed(1)}%), output ${logger.totalOutput.toLocaleString()} (reasoning billed as output).`,
  );
  out.push("");
  const share = (n: number) => (totalCalls ? `${((n / totalCalls) * 100).toFixed(1)}%` : "—");
  out.push("## Plain-English edits");
  out.push("");
  out.push(
    "| Sequence | Edits | Passed | 1st try | 2nd try | 3rd try | Not passed | Calls | Cost | Median time |",
  );
  out.push("|---|---|---|---|---|---|---|---|---|---|");
  let editCost = 0;
  let editCalls = 0;
  for (const seq of sequences) {
    const seqSteps = editSteps.filter((s) => s.sequence === seq.id);
    const passed = seqSteps.filter((s) => s.passed === true);
    const first = passed.filter((s) => s.attempts === 1).length;
    const second = passed.filter((s) => s.attempts === 2).length;
    // Attempts are capped at 3 per turn; >= 3 also covers the rare
    // chained-retry path that issues extra calls within the 3rd attempt.
    const third = passed.filter((s) => Number(s.attempts ?? 0) >= 3).length;
    const calls = callsBy((c) => c.sequence === seq.id);
    editCalls += calls;
    const cost = costBy((c) => c.sequence === seq.id);
    editCost += cost;
    const ms = seqSteps.map((s) => Number(s.durationMs ?? 0));
    out.push(
      `| ${seq.id} | ${seqSteps.length} | ${passed.length} | ${first} | ${second} | ${third} | ${seqSteps.length - passed.length} | ${calls} | ${fmtUsd(cost)} | ${fmtMs(median(ms))} |`,
    );
  }
  out.push("");
  out.push(`Edit calls: ${editCalls} (${share(editCalls)} of all calls), ${fmtUsd(editCost)} in total.`);
  out.push("");
  out.push("## Layout");
  out.push("");
  out.push("| Steps checked | Layout failures |");
  out.push("|---|---|");
  const checkedSteps = editSteps.filter(
    (s) => typeof s.layoutOk === "boolean",
  );
  const layoutFailures = checkedSteps.filter((s) => s.layoutOk !== true);
  out.push(`| ${checkedSteps.length} | ${layoutFailures.length} |`);
  out.push("");
  for (const s of layoutFailures) {
    out.push(
      `- ${s.sequence} step ${s.step} (run ${s.run}): ${String(s.layoutReason ?? "").slice(0, 200)}`,
    );
  }
  if (layoutFailures.length > 0) out.push("");

  out.push("## Slips built from a reference");
  out.push("");
  out.push("| Reference | Paper | Passed | 1st call | 2nd/3rd call | Layout OK before | Layout OK after | Calls | Cost | Visual edited | Visual kept |");
  out.push("|---|---|---|---|---|---|---|---|---|---|---|");
  const buildRefs = [...new Set(buildRuns.map((r) => String(r.ref)))].sort();
  for (const ref of buildRefs) {
    const refRuns = buildRuns.filter((r) => r.ref === ref);
    const passed = refRuns.filter((r) => r.passed === true);
    const first = passed.filter((r) => r.attempts === 1).length;
    const later = passed.filter((r) => Number(r.attempts ?? 0) > 1).length;
    // Calls/cost cover the build turn and the visual-check turn.
    const calls = callsBy((c) => c.ref === ref);
    const edited = refRuns.filter(
      (r) => (r.visual as Record<string, unknown>)?.outcome === "template",
    ).length;
    const kept = refRuns.filter(
      (r) => (r.visual as Record<string, unknown>)?.outcome === "kept",
    ).length;
    const cost = costBy((c) => c.ref === ref);
    const layoutOkCount = refRuns.filter((r) => r.layoutOk === true).length;
    const layoutChecked = refRuns.filter((r) => typeof r.layoutOk === "boolean").length;
    const layoutAfterOkCount = refRuns.filter((r) => r.layoutAfterOk === true).length;
    const layoutAfterChecked = refRuns.filter((r) => typeof r.layoutAfterOk === "boolean").length;
    out.push(
      `| ${ref} | ${refRuns[0]?.paper ?? ""} | ${passed.length}/${refRuns.length} | ${first} | ${later} | ${layoutOkCount}/${layoutChecked} | ${layoutAfterOkCount}/${layoutAfterChecked} | ${calls} | ${fmtUsd(cost)} | ${edited} | ${kept} |`,
    );
  }
  out.push("");

  out.push("## Junk turned away");
  out.push("");
  out.push("| Category | File | Passed | Calls | Cost |");
  out.push("|---|---|---|---|---|");
  const junkByFile = [...new Set(junkRuns.map((r) => String(r.file)))].sort();
  for (const file of junkByFile) {
    const fileRuns = junkRuns.filter((r) => r.file === file);
    const passed = fileRuns.filter((r) => r.passed === true).length;
    const calls = callsBy((c) => c.file === file);
    const cost = costBy((c) => c.file === file);
    out.push(`| ${fileRuns[0]?.category ?? ""} | ${file} | ${passed}/${fileRuns.length} | ${calls} | ${fmtUsd(cost)} |`);
  }
  out.push("");

  out.push("## By difficulty");
  out.push("");
  out.push("| Difficulty | Steps | Passed |");
  out.push("|---|---|---|");
  for (const diff of ["Easy", "Medium", "Medium-hard", "Hard"]) {
    const diffSteps = editSteps.filter((s) => s.difficulty === diff);
    out.push(
      `| ${diff} | ${diffSteps.length} | ${diffSteps.filter((s) => s.passed === true).length} |`,
    );
  }
  out.push("");

  out.push("## Try again");
  out.push("");
  out.push("| Sequence | Step | Passed |");
  out.push("|---|---|---|");
  if (trySteps.length === 0) out.push("| (no failed edits to retry) | — | — |");
  for (const s of trySteps) {
    out.push(`| ${s.sequence} | ${s.step} | ${s.passed === true ? "yes" : "no"} |`);
  }
  out.push("");

  out.push("## Failures");
  out.push("");
  const layoutFailedBuilds = buildRuns.filter(
    (r) =>
      (r.layoutOk === false || r.layoutAfterOk === false) && r.passed === true,
  );
  const failures = [
    ...editSteps.filter((s) => s.passed !== true),
    ...buildRuns.filter((r) => r.passed !== true),
    ...layoutFailedBuilds,
    ...junkRuns.filter((r) => r.passed !== true),
  ];
  if (failures.length === 0) out.push("(none)");
  for (const f of failures) {
    const where =
      f.kind === "edit-step"
        ? `${f.sequence} step ${f.step} (run ${f.run})`
        : f.kind === "build-run"
          ? `${f.ref} (run ${f.run})`
          : `${f.file} (run ${f.run})`;
    const detail = f.errorDetail ? ` [${String(f.errorDetail).slice(0, 160)}]` : "";
    const layoutNote =
      f.layoutOk === false
        ? ` Layout failed: ${String(f.layoutReason ?? "").slice(0, 200)}`
        : f.layoutAfterOk === false
          ? ` Layout failed after visual check: ${String(f.layoutAfterReason ?? "").slice(0, 200)}`
          : "";
    out.push(
      `- ${where}: ${f.outcome ?? ""} — ${String(f.checkReason ?? f.reason ?? f.summary ?? "").slice(0, 160)}${layoutNote}${detail}`,
    );
  }
  out.push("");
  void editCost;
  return out.join("\n") + "\n";
}

main().catch((err: unknown) => {
  console.error(err instanceof Error ? err.stack ?? err.message : err);
  process.exit(1);
});


