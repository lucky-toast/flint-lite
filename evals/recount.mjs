#!/usr/bin/env node
// Recompute every number in a results summary from calls.jsonl and
// steps.jsonl/runs.jsonl alone, with no Ember calls.
//   node evals/recount.mjs [results-dir...] [--check]
// Without --check it prints the recomputed tables. With --check it also
// compares the totals against each dir's summary.md and exits nonzero on
// mismatch. Prices match src/core/ember.ts.
import { existsSync, readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";

const UNCACHED = 0.1;
const CACHED = 0.004;
const OUTPUT = 0.5;

function readJsonl(path) {
  if (!existsSync(path)) return [];
  return readFileSync(path, "utf8")
    .split(/\r?\n/)
    .filter((l) => l.trim())
    .map((l) => JSON.parse(l));
}

function costForUsage(usage) {
  if (!usage) return 0;
  const uncached = usage.inputTokens - usage.cachedInputTokens;
  return (uncached * UNCACHED + usage.cachedInputTokens * CACHED + usage.outputTokens * OUTPUT) / 1_000_000;
}

function median(values) {
  if (!values.length) return 0;
  const s = [...values].sort((a, b) => a - b);
  const mid = Math.floor(s.length / 2);
  return s.length % 2 === 0 ? (s[mid - 1] + s[mid]) / 2 : s[mid];
}

function recount(dir) {
  const calls = readJsonl(join(dir, "calls.jsonl"));
  const steps = readJsonl(join(dir, "steps.jsonl"));
  const runs = readJsonl(join(dir, "runs.jsonl"));
  let cost = 0;
  let input = 0;
  let cached = 0;
  let output = 0;
  for (const c of calls) {
    const usage = c.response?.usage ?? null;
    cost += costForUsage(usage);
    input += usage?.inputTokens ?? 0;
    cached += usage?.cachedInputTokens ?? 0;
    output += usage?.outputTokens ?? 0;
  }
  const editSteps = steps.filter((s) => s.kind === "edit-step");
  const trySteps = steps.filter((s) => s.kind === "try-again-step");
  const buildRuns = runs.filter((r) => r.kind === "build-run");
  const junkRuns = runs.filter((r) => r.kind === "junk-run");
  const costFor = (pred) => calls.filter(pred).reduce((n, c) => n + (c.costUsd ?? costForUsage(c.response?.usage ?? null)), 0);
  const sequences = [...new Set(editSteps.map((s) => s.sequence))].sort();
  const lines = [];
  lines.push(`calls: ${calls.length}  cost: $${cost.toFixed(4)}  ` +
    `per-1000: $${calls.length ? ((cost / calls.length) * 1000).toFixed(4) : "—"}  ` +
    `input: ${input} (cached ${input ? ((cached / input) * 100).toFixed(1) : "—"}%)  output: ${output}`);
  for (const seq of sequences) {
    const seqSteps = editSteps.filter((s) => s.sequence === seq);
    const passed = seqSteps.filter((s) => s.passed === true);
    // Calls/cost per group come from calls.jsonl itself (edit + try-again),
    // so the per-group sums always add up to the totals.
    const callsFor = calls.filter((c) => c.sequence === seq).length;
    lines.push(
      `${seq}: edits=${seqSteps.length} passed=${passed.length} ` +
      `1st=${passed.filter((s) => s.attempts === 1).length} ` +
      `2nd=${passed.filter((s) => s.attempts === 2).length} ` +
      `3rd=${passed.filter((s) => (s.attempts ?? 0) >= 3).length} ` +
      `missed=${seqSteps.length - passed.length} calls=${callsFor} ` +
      `cost=$${costFor((c) => c.sequence === seq).toFixed(4)} ` +
      `median=${(median(seqSteps.map((s) => s.durationMs ?? 0)) / 1000).toFixed(1)}s`,
    );
  }
  for (const ref of [...new Set(buildRuns.map((r) => r.ref))].sort()) {
    const refRuns = buildRuns.filter((r) => r.ref === ref);
    const passed = refRuns.filter((r) => r.passed === true);
    const callsFor = calls.filter((c) => c.ref === ref).length;
    lines.push(
      `build ${ref}: passed=${passed.length}/${refRuns.length} ` +
      `1st=${passed.filter((r) => r.attempts === 1).length} ` +
      `later=${passed.filter((r) => (r.attempts ?? 0) > 1).length} ` +
      `calls=${callsFor} ` +
      `cost=$${costFor((c) => c.ref === ref).toFixed(4)} ` +
      `layoutOk=${refRuns.filter((r) => r.layoutOk === true).length}/${refRuns.filter((r) => typeof r.layoutOk === "boolean").length} ` +
      `layoutAfterOk=${refRuns.filter((r) => r.layoutAfterOk === true).length}/${refRuns.filter((r) => typeof r.layoutAfterOk === "boolean").length} ` +
      `layoutFailed=${refRuns.filter((r) => r.layoutOk === false).length} ` +
      `layoutAfterFailed=${refRuns.filter((r) => r.layoutAfterOk === false).length} ` +
      `visualEdited=${refRuns.filter((r) => r.visual?.outcome === "template").length} ` +
      `visualKept=${refRuns.filter((r) => r.visual?.outcome === "kept").length}`,
    );
  }
  for (const file of [...new Set(junkRuns.map((r) => r.file))].sort()) {
    const fileRuns = junkRuns.filter((r) => r.file === file);
    const callsFor = calls.filter((c) => c.file === file).length;
    lines.push(
      `junk ${fileRuns[0]?.category ?? ""}/${file}: passed=${fileRuns.filter((r) => r.passed === true).length}/${fileRuns.length} ` +
      `calls=${callsFor} ` +
      `cost=$${costFor((c) => c.file === file).toFixed(4)}`,
    );
  }
  for (const diff of ["Easy", "Medium", "Medium-hard", "Hard"]) {
    const d = editSteps.filter((s) => s.difficulty === diff);
    if (d.length) lines.push(`difficulty ${diff}: ${d.filter((s) => s.passed).length}/${d.length}`);
  }
  lines.push(`try-again: ${trySteps.filter((s) => s.passed).length}/${trySteps.length}`);
  const checked = editSteps.filter((s) => typeof s.layoutOk === "boolean");
  lines.push(`layout: checked=${checked.length} failed=${checked.filter((s) => s.layoutOk === false).length}`);
  return { lines, cost, calls: calls.length };
}

const args = process.argv.slice(2);
const check = args.includes("--check");
const dirs = args.filter((a) => a !== "--check");
const roots = dirs.length
  ? dirs
  : existsSync(join(import.meta.dirname, "results"))
    ? readdirSync(join(import.meta.dirname, "results"))
        .map((d) => join(import.meta.dirname, "results", d))
        .sort()
    : [];

let failed = false;
for (const dir of roots) {
  const { lines, cost, calls } = recount(dir);
  console.log(`== ${dir} ==`);
  for (const l of lines) console.log(l);
  if (check) {
    const summary = existsSync(join(dir, "summary.md"))
      ? readFileSync(join(dir, "summary.md"), "utf8")
      : "";
    const m = /\*\*Live runs against Muse Ember: (\d+) calls, \$([\d.]+) in total\*\*/.exec(summary);
    if (!m) {
      console.log("  check: no totals line found in summary.md");
      failed = true;
    } else if (Number(m[1]) !== calls || Math.abs(Number(m[2]) - cost) > 0.001) {
      console.log(
        `  check MISMATCH: summary says ${m[1]} calls / $${m[2]}, recount says ${calls} / $${cost.toFixed(4)}`,
      );
      failed = true;
    } else {
      console.log("  check: summary totals match");
    }
  }
}
process.exit(failed ? 1 : 0);
