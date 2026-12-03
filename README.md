# Flint Lite

Flint is meant to be a plug-in for SlipMaker. SlipMaker lets small online sellers customize and standardize their packing slips across various selling platforms. Flint lets small online sellers change and customize their packing slips by chatting; describe the change and Flint, powered by Meta's Muse Ember, edits the Liquid template.

Sellers can customize a built-in template or start from a sketch or a screenshot - which Flint builds into a template and then checks against a picture of its own result. Flint asks follow-up questions when a request is vague. Every edit is checked against example orders specific to the seller's shop before the seller sees it. The seller then previews each change with the new version alongside the previous version and can keep, retry, or discard a change. This hackathon build runs as a standalone web app; next, it plugs into SlipMaker, which opens Flint on the seller's own templates and saves the result back.

**Try it:** https://flint-lite.amarizoft.dev, with three demo shops: Clay Corner (ceramics), Second Stitch (vintage clothing) and Sticker Barn (stickers and prints). Without an access code it runs in replay mode, which plays recorded responses on Clay Corner and spends nothing.

**Demo video:** __coming soon__

Built for the 2026 Muse Ember Hackathon.

## How it uses Muse Ember

- **Responses API with tools:** `edit_template` (find/replace edits), `ask_clarification`, and `reply` for edits; `create_template` and `reject_reference` for references; `keep_template` for the visual check. Plain-text answers are handled too: Flint is nudged to call a tool, and text is shown as a reply.
- **Follow-up answers chained with `previous_response_id`:** the app stores the last response id and the tool call, and sends them back so Ember can continue the same thread while the template the seller sees stays unchanged until a check passes.
- **Image input for references and the visual check:** reference images are sent downscaled with the build request, and the visual check sends both the reference and a picture of the built slip.
- **Checked then retried:** every edit is validated against every example order for the seller's shop; the exact error is sent back to Ember and the turn retries up to 3 attempts. Filters inside a `for` tag are rejected by validation.
- **Cheap by design:** stable content is sent first so prompt caching holds (stable prompts, fixed cache key in `src/core/ember.ts`), output sizes are capped per turn type, and a server-side total budget (a Durable Object reserve/settle cap) stops new work when the demo budget is spent.
- **Backed by the live evals:** the same prompts, tools, turn loop and validation are imported by the eval harness, so the numbers below are the app's real code paths.

## Test results

Live runs against Muse Ember: 1381 calls, $0.79 in total.

| Test | Result | Cost |
|---|---|---|
| Plain-English edits | **971 of 1012 (95.9%)**: 919 on Flint's first call, 52 auto-fixed before the seller saw them (50 on the 2nd try, 2 on the 3rd); 1010 (99.8%) after one Try again | $0.3890 ($0.3844 per 1,000 edits; median 2.4 s per edit step) |
| Slips built from a reference | **100 of 100** valid, 89 on the first call | $0.3908 ($3.9080 per 1,000 builds; median 21.5 s per build) |
| Junk turned away | **58 of 60** turned away | $0.0080 ($0.1333 per 1,000 files; median 1.1 s per file) |

| Reference | Built | Layout OK after visual check |
|---|---|---|
| Design mock-up (design.png, Letter) | 50 of 50 | 24 of 50 |
| Hand sketch (sketch.jpg, 4x6) | 50 of 50 | 32 of 50 |

| Junk | Turned away |
|---|---|
| Blank pages | 32 of 32 |
| Random photos | 12 of 12 |
| Screenshots | 8 of 8 |
| Other (blurry photo, website screenshot) | 6 of 8 |

No questions during the edit runs: every edit came back as an `edit_template` call. 85.8% of input tokens were cached. Layout was checked on every edit (1012 checked, 0 failures). See [evals/results/README.md](evals/results/README.md) for the full results and raw logs.

## Project layout

| Path | What is there |
|---|---|
| `src/core/` | Shared app logic: `ember.ts` (client, cost, cache), `tools.ts`, `prompts.ts`, `turn.ts` (edit/reference/visual-check turn loops), `liquid.ts`, `applyEdits.ts`, and `data/` (demo shops and built-in templates) |
| `src/web/` | The React app (`App.tsx`, `captureSlip.ts`, `savedTemplates.ts`); built to `dist/` by Vite |
| `worker/` | The Cloudflare Worker (`index.ts`): `/api/*` routes plus the `BudgetDO` Durable Object for the total budget |
| `scripts/` | `check-templates.ts` and `check-turn.ts` (offline checks) |
| `evals/` | The live eval harness (`run.ts`, `sequences.ts`, `checks.ts`, `lib.ts`, `recount.mjs`) and results under `evals/results/` |
| `wrangler.jsonc` | Worker name, entry point, assets (`dist/`) and vars |
| `vite.config.ts` | Serves `src/web`, proxies `/api` to the Worker locally |

## Local setup

No Node version is pinned in `package.json`, so use the current Node LTS. Then:

```
npm install
cp .dev.vars.example .dev.vars
npm run dev
```

`npm run dev` starts the Worker on port 8787 (`wrangler dev --port 8787`) and Vite, which proxies `/api` to it. Fill in `.dev.vars` first:

| Key | Value |
|---|---|
| `LIVE_MODE` | `"on"` / `"off"` kill switch |
| `EMBER_BASE_URL` | Muse Ember API base URL |
| `EMBER_API_KEY` | Muse Ember API key |
| `ACCESS_CODE` | Code the seller enters to use the live endpoints |

## Checks

| Script | What it does |
|---|---|
| `npm run typecheck` | Type-checks the app and the Worker |
| `npm run build` | Type-checks, then builds the web app |
| `npm run check-templates` | Checks the built-in templates offline |
| `npm run check-turn` | Checks the turn loop offline |
| `npm run eval:dry-run` | Eval dry run (no Ember calls) |
| `npm run eval:smoke` | One-run eval smoke test, live |
| `npm run eval:recount` | Recounts the latest results dir |
| `npx tsx evals/run.ts ...` | Full live eval run (live; spends money) |

Only the evals and live use of the app spend money; the offline checks use a fake Ember.

## Production

- Deploy: `npm run deploy` (builds the web app, then `wrangler deploy`).
- Secrets: `npx wrangler secret put EMBER_API_KEY` (and `ACCESS_CODE`). `EMBER_BASE_URL` and `LIVE_MODE` are vars in `wrangler.jsonc`.
- Custom domain: flint-lite.amarizoft.dev is attached to the Worker in the Cloudflare dashboard (Workers & Pages > the Worker > Settings > Domains & Routes), not in `wrangler.jsonc`.
- `GET /api/status` returns `{ live, remainingUsd }` for the current budget.
- Sellers enter an access code via the `#code=` link; it is sent on the `/api/*` calls.
- Total budget: $0.50 (`BUDGET_CAP_USD` in `worker/index.ts`); once it is spent the live endpoints refuse new work.
- Kill switch: `LIVE_MODE` (`"on"`/`"off"`); anything but `"on"` (or a missing Ember key) turns live requests off and the app tells the seller it isn't available: the live endpoints return 503 with "Flint is offline right now. Try again later."

README rewrite done: new [evals/results/README.md](evals/results/README.md), trimmed [evals/README.md](evals/README.md) (results linked to the new file), and fixed [README.md](README.md) with the garbled table replaced. All ASCII; no commands run and nothing committed.
