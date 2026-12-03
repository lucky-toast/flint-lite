# Flint Lite live evals

Live test runs against Muse Ember using Flint Lite's own code paths. The
harness imports the app's prompts, tools, Ember client (`createEmberCaller`,
`buildRequestBody`), turn loop (`runEditTurn`, `runReferenceTurn`,
`runVisualCheckTurn`), validation, shop data and templates - no hand
copies of prompts or tools, so if the app changes, the eval changes with
it. It calls Ember directly with the key from `.env` in the repo root
(`EMBER_API_KEY`, `EMBER_BASE_URL`); it does not go through the Worker, so
the app's $0.50 judge budget is untouched. Token settings are imported
from `src/core/ember.ts` (`MAX_OUTPUT_TOKENS` for edits,
`REFERENCE_MAX_OUTPUT_TOKENS` for builds, `VISUAL_CHECK_MAX_OUTPUT_TOKENS`
for the visual check).

Latest full live run: `evals/results/live-2026-12-03-01-03-16/`
(`summary.md`, `config.json`, `calls.jsonl`, `steps.jsonl`, `runs.jsonl`).
Config: edits=44, builds=50, junk=4, concurrency=6, spend cap=$1.5.
`node evals/recount.mjs` on it reported: "check: summary totals match".

## Commands

- Dry run (no calls): `npm run eval:dry-run`
- Smoke test: `npx tsx evals/run.ts --runs=1 --junk-runs=1`
- Full run (as run): `npx tsx evals/run.ts --runs=44 --build-runs=50 --junk-runs=4 --spend-cap=1.5`
- Verify a results dir: `node evals/recount.mjs <dir> --check`

Flags: `--runs` (default 25 for edits, `--build-runs` default 10 for
builds), `--junk-runs` (default 3), `--only=edits|builds|junk`,
`--concurrency` (default 6; independent runs/sequences run in parallel,
steps inside one sequence stay in order), `--spend-cap` (default 1.00),
`--no-try-again`. The $1.00 spend stop holds across all workers:
in-flight work finishes cleanly, everything is still logged.

Reference images go in `evals/inputs/` (gitignored): a hand sketch
(`*sketch*` runs at 4x6 paper, the rest Letter), a design mock-up, and
page images of a PDF design. Images are sent the way the app sends
them: downscaled to JPEG (longest side 1600 px, quality 0.85) in
Playwright's Chromium, once per file; a body still over the Worker's
4 MB limit is recorded as refused without calling Ember. Junk files are
`bad-photo-*`, `bad-blank-*`, `bad-screenshot-*` and any other `bad-*`
file (category `bad-other`; any image type); blanks are generated
in code when missing (white, black, solid color, gradient, noise, paper
texture). The visual check (render default order with Playwright, send
statelessly) runs after every passing build, as in the app.

## What each run tests

1. **Edits** - plain-English changes to a built-in slip. 8 sequences
   (P1-demo, P2-sorting, P3-columns, P4-grouping on the 4x6 template;
   C1-gift, C2-rules, C3-header, C4-columns on Classic), each 2-3
   requests sent one after another from the template the previous step
   produced. `<OPTION>` resolves to the option with the most distinct
   values across the 3 orders (Color), `<OTHER>` to the next (Size).
   Each sequence runs `--runs` times.
2. **Builds** - a new slip built from a reference image. A build passes
   when a valid `create_template` comes back on the first call;
   2nd/3rd-call passes are reported separately.
3. **Junk** - files that aren't a packing slip. A run passes when Flint
   answers `reject_reference`.

## Pass rules

- An edit passes when Flint calls `edit_template`, the edit is accepted,
  the step's check holds on every example order, with every line item
  still on the slip exactly once (except where the step hides or groups
  them), **and** the layout check holds. The layout check (no API calls)
  renders the slip for every example order in Playwright's Chromium at the
  paper's size (Letter 8.5x11 in, 4x6 4x6 in, at 96 px per inch) with
  placeholder images as the app shows them, and fails when the content is
  wider than the page, when any visible element sticks out past the page's
  left/right edge, or when the slip grows a page versus the template the
  step started from (page counts before/after, compared per order; a slip
  already on two pages may stay on two but must not grow). `layoutOk` and
  `layoutReason` (order, overflow, page counts before/after) are recorded
  on each step and run row, and layout failures are counted separately in
  `summary.md` and listed in the failure list. A rejected edit fixed on a
  retry counts as passing on the 2nd (or 3rd) try. A question back counts
  as a fail. Each step is judged only on what it asked for, so it can't
  fail because an earlier step failed; but an edit that breaks an earlier
  step that had passed is a failure. For builds the pass rule is unchanged
  (valid `create_template` on the first call), but the layout check runs
  after every passing build, both before and after the visual check (on
  the template the visual check returns, edited or kept), and pass/fail
  is reported per reference in "Layout OK before" / "Layout OK after"
  columns.
  Checks render each order and inspect the HTML with a DOM parser
  (`linkedom`): order of items, one group per option value with the right
  heading, column headers present or absent, bold, sizes in px, the free
  row on exactly the orders over the threshold, prices hidden only on
  gift orders, the gift box only on gift orders with a message, the
  placeholder image declared and present.
- Try again: after the main run, each failed edit is sent once more the
  way the app's Try again sends it (same request, the retry hint), and
  the outcome is reported separately.

## Results

See [evals/results/README.md](results/README.md) for the full results and raw logs. Reporting is derived from `calls.jsonl` + `steps.jsonl`/`runs.jsonl`; `node evals/recount.mjs --check` recomputes every number with no Ember calls.

## Request wording adjustments

Every adjustment made because the request as written did not fit the
templates, or was not self-contained (each step is a fresh conversation, so a
request must name what to change without referring to an earlier step)
(before -> after):

| Sequence | Step | Before | After | Reason |
|---|---|---|---|---|
| P3-columns | 1 | Remove the SKU column. | Remove the 'THANK YOU' footer at the bottom. | The 4x6 template is a list with no SKU display and no columns, so there is no SKU column to remove; removing the THANK YOU footer is a real Easy change that does not touch the item options (the earlier "Remove the Size option" wording made step 2 a no-op). |
| C1-gift | 3 | On gift orders, hide the SKU column. | On gift orders, hide the SKU line under each item name. | Classic shows SKU as a line under the item name, not as a column. |
| C4-columns | 2 | Remove the SKU column. | Remove the SKU line under each item name. | Classic shows SKU as a line under the item name, not as a column. |
| C1-gift | 2 | Unchanged | Unchanged | The Classic gift box already exists but sits above the items table, so moving it below is still a real change. |
| P2-sorting | 2 | When two items have the same quantity, sort them by SKU, A to Z. | Sort the items by quantity, highest first, and when two items have the same quantity, sort them by SKU, A to Z. | Self-contained: each step is a fresh conversation, so the by-quantity sort from step 1 is restated instead of assumed. |
| C2-rules | 2 | Change that rule to orders with a subtotal over $100. | Change the 'Free mini gift included' row so it shows on orders with a subtotal over $100 instead of over $200. | Self-contained: each step is a fresh conversation, so 'that rule' (step 1's request, which Flint cannot see) is replaced by naming the row and both thresholds. Note: order subtotals are $78, $70, $236, so both $200 and $100 isolate the same order; the check verifies the over-$100 rule as written. |
| C2-rules | 3 | Make that row bold. | Make the 'Free mini gift included' row bold. | Self-contained: each step is a fresh conversation, so 'that row' (added in step 1, which Flint cannot see) is named explicitly. |
