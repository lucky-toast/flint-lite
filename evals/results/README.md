# Eval results

Live runs of Flint against Muse Ember (`muse-ember-1.0`), run 1 Dec 2026 in the evening ET (folder name is UTC), concurrency 6, spend cap $1.50, on the sample shop Aurora Maple Works with 3 example orders. The run folder `live-2026-12-03-01-03-16/` holds the raw call log with token usage, cost, latency and response for every call (`calls.jsonl`); one row per edit step (`steps.jsonl`) and per run (`runs.jsonl`); the generated summary (`summary.md`); and the run config (`config.json`).

## Overview

| Run | What it tests | Result | Ember calls | Cost |
|---|---|---|---|---|
| [Edits](#edits) | Plain-English edits to a built-in slip | 971 of 1012 (95.9%) | 1107 | $0.3890 |
| [Builds](#builds) | A new slip built from a reference image | 100 of 100 (100%) | 214 | $0.3908 |
| [Junk](#junk) | Files that are not a packing slip | 58 of 60 (96.7%) | 60 | $0.0080 |
| **Total** | | | **1381** | **$0.7877** |

Try again calls are not counted separately in `summary.md`: the 1107 edit calls are the reported total, and the Try again subsection below reports outcomes (sent/fixed/still failed) only.

Prices: $0.10 per 1M input, $0.004 per 1M cached input, $0.50 per 1M output; reasoning is billed as output (input 4,978,896 tokens, cached 85.8%; output 1,400,078 tokens, run-wide totals only).

All shops, orders and customers are made-up sample data.

## How to recount

From the repo root:

```
node evals/recount.mjs evals/results/live-2026-12-03-01-03-16 --check
```

This recomputes every number from the raw logs with no new Ember calls.

## Edits

Folder: `live-2026-12-03-01-03-16/` (`steps.jsonl` for the steps, `calls.jsonl` for the calls, `runs.jsonl` for the runs).

What Flint gets: 8 sequences of 2-3 plain-English steps sent one after another on the same slip, starting from the template the previous step produced. `P` sequences (P1-P4) run on the 4x6 template, `C` sequences (C1-C4) run on Classic. Each sequence ran 44 times. 8 sequences x 44 runs = 1012 edits in total (P1-demo has 2 steps x 44 = 88 edits; the other seven have 3 steps x 44 = 132 edits each).

**Pass rule:** an edit passes when Flint calls `edit_template`, the edit is accepted, the step's check holds on every example order, earlier steps that had passed still hold, the app's validation passes, and the layout check passes. A rejected edit is sent back to Ember with the error and a fix counts as a 2nd or 3rd try. A question back counts as a fail.

| Sequence | Requests | Edits | Passed | 1st try | 2nd try | 3rd try | Not passed | Calls | Cost | Median time |
|---|---|---|---|---|---|---|---|---|---|---|
| P1-demo | sort by SKU; group by Color | 88 | 54 (61.4%) | 33 | 21 | 0 | 34 | 143 | $0.0915 | 6.3 s |
| P2-sorting | sort by qty, then SKU; bold names | 132 | 132 (100%) | 104 | 26 | 2 | 0 | 162 | $0.0457 | 3.4 s |
| P3-columns | remove footer; show Color only; 48px order number | 132 | 132 (100%) | 132 | 0 | 0 | 0 | 132 | $0.0256 | 1.9 s |
| P4-grouping | group by Color; Z-to-A sort; Pieces line | 132 | 132 (100%) | 131 | 1 | 0 | 0 | 133 | $0.0869 | 4.5 s |
| C1-gift | hide prices on gift; gift box below; hide SKU on gift | 132 | 132 (100%) | 132 | 0 | 0 | 0 | 132 | $0.0443 | 2.8 s |
| C2-rules | free row over $200; over $100; bold row | 132 | 132 (100%) | 132 | 0 | 0 | 0 | 132 | $0.0234 | 1.9 s |
| C3-header | logo 120px; badge image; thank-you bottom line | 132 | 132 (100%) | 132 | 0 | 0 | 0 | 132 | $0.0369 | 2.4 s |
| C4-columns | Color/Size columns; remove SKU line; rename Qty | 132 | 125 (94.7%) | 123 | 2 | 0 | 7 | 141 | $0.0346 | 1.9 s |
| **All** | | **1012** | **971 (95.9%)** | **919** | **50** | **2** | **41** | **1107** | **$0.3890** | **2.4 s** |

- Cost per 1,000 edits: $0.3844 (1107 calls, $0.3890 total).
- Caching: run-wide only in `summary.md`: input 4,978,896 tokens, cached 85.8%; output 1,400,078 tokens (reasoning billed as output). There is no per-edit token split.
- Questions: none. Every edit came back as an `edit_template` call: 919 on the 1st try, 50 on the 2nd, 2 on the 3rd. No `ask_clarification` or `reply` calls.
- Layout: 1012 steps checked, 0 failures.
- Failures (grouped):
  - P1-demo step 2 x34: lost step 1's SKU sort while adding the requested Color tables ("item order is not by SKU" on the Typical order).
  - C4-columns step 1 x7: put Color/Size columns somewhere other than right after Item ("Color/Size are not right after Item" on the Typical order).

### By difficulty

Levels, from how `evals/sequences.ts` assigns them: Easy is a single plain display tweak (remove a line or footer, bold, resize, rename, show one option). Medium is one structural change (sort, move or add a column or image). Medium-hard is a conditional change that depends on the order (gift orders, subtotal thresholds). Hard is grouped output across option values (one table per value, ordering of the groups, counts per group).

| Level | Edits | Passed | Which edits (sequence-step) |
|---|---|---|---|
| Easy | 440 | 440 (100%) | P2-sorting step 3 bold names; P3-columns steps 1-3 remove footer, Color only, 48px number; C1-gift step 3 hide SKU on gift; C2-rules step 3 bold free row; C3-header steps 1,3 logo 120px, thank-you line; C4-columns steps 2,3 SKU line, Qty rename |
| Medium | 176 | 169 (96.0%) | P1-demo step 1 sort by SKU (44 of 44); P2-sorting step 1 sort by qty (44 of 44); C3-header step 2 badge image (44 of 44); C4-columns step 1 Color/Size columns (37 of 44) |
| Medium-hard | 220 | 220 (100%) | P2-sorting step 2 qty then SKU; C1-gift steps 1,2 hide prices, box below; C2-rules steps 1,2 free row over $200, over $100 |
| Hard | 176 | 142 (80.7%) | P1-demo step 2 group by Color (10 of 44); P4-grouping steps 1-3 group, Z-to-A, Pieces (132 of 132) |

### Try again

Row source: the `Try again` block in `summary.md` (one row per retried failed edit: sequence, step, yes/no). The 41 failed edits were sent once more the way the app's Try again button does; 39 passed. So edits reach 1010 of 1012 (99.8%) after at most one Try again. The 2 still failing are C4-columns step 1.

| Sequence | Step | Sent | Fixed | Still failed |
|---|---|---|---|---|
| P1-demo | 2 | 34 | 34 | 0 |
| C4-columns | 1 | 7 | 5 | 2 |

### Files

| File | What it holds |
|---|---|
| `summary.md` | The generated summary: totals, per-sequence/per-reference/per-file tables, difficulty, Try again, failure list |
| `calls.jsonl` | One row per Ember call: token usage, cost, latency, request (image data stripped, see below) and response |
| `steps.jsonl` | One row per edit step: sequence, step, request text, difficulty, outcome, attempts, passed, check reason, layout result, template after |
| `runs.jsonl` | One row per run: sequence/file, passed, layout result, duration |
| `config.json` | The run config: counts, concurrency, spend cap, token caps, sequences, and the input file names |

## Builds

What Flint gets: a reference image and the request to build a new slip, then `create_template` builds it and the visual check compares a picture of the result with the reference. Each reference ran 50 times.

**Pass rule:** a build passes when a valid `create_template` call comes back on the 1st call. 2nd/3rd-call passes are reported separately (see `evals/README.md` for the harness pass rules).

| Reference | Passed | 1st call | 2nd/3rd call | Layout OK before / after the visual check | Calls | Cost | Visual check edited / kept |
|---|---|---|---|---|---|---|---|
| Design mock-up (design.png, Letter) | 50 of 50 | 40 | 10 | 49 of 50 / 24 of 50 | 112 | $0.2069 | 50 / 0 |
| Hand sketch (sketch.jpg, 4x6) | 50 of 50 | 49 | 1 | 12 of 50 / 32 of 50 | 102 | $0.1839 | 49 / 0 |
| **All** | **100 of 100** | **89** | **11** | | **214** | **$0.3908** | **99 / 0** |

- Cost per 1,000 builds: $3.9080 (214 calls, $0.3908 total).
- Median time per reference build (build plus visual check): 21.5 s.
- Open finding: builds can come out wider than the paper. Layout OK before to after: design 49 to 24 of 50, sketch 12 to 32 of 50. So the visual check helps the sketch and hurts the design.

## Junk

The same build request with a file that is not a slip. Each file ran 4 times. A run passes when Flint calls `reject_reference` and tells the seller what to upload instead.

| Category | Files | Passed | Calls | Cost |
|---|---|---|---|---|
| Blank pages | 8 | 32 of 32 | 32 | $0.0033 |
| Random photos | 3 | 12 of 12 | 12 | $0.0012 |
| Screenshots | 2 | 8 of 8 | 8 | $0.0008 |
| Other: a blurry photo and a website screenshot | 2 | 6 of 8 | 8 | $0.0027 |
| **All** | **15** | **58 of 60** | **60** | **$0.0080** |

- Cost per 1,000 files: $0.1333 (60 calls, $0.0080 total).
- Median time per junk file: 1.1 s.
- Failures: both are bad-blurry.png (runs 1 and 4): Flint built a template instead of turning it away. The other 2 runs of it were turned away, asking for a sharper photo.

## What is not here

The reference and junk image files are not in this folder. They live in `evals/inputs/` (git-ignored; some are personal photos and screenshots), so `calls.jsonl` keeps the requests but not the image data: per `evals/lib.ts` (`sanitizeForLog`), image data URLs are replaced with the input file name and byte count and `dataUrl: "[stripped]"`, or with `dataUrl: "[stripped]"` plus the character count when the file is unknown. Earlier dry and smoke runs were not kept.
