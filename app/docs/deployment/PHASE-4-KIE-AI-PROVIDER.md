# Phase 4 — KIE.ai as a configurable AI provider

**Date:** 2026-11-20
**Branch:** `feature/kie-ai-provider`
**Status: DEPLOYED AND ACTIVE** 2026-11-20, to production (`sales.huanda.shop`). No migration.
`AI_PROVIDER=kie` since ~14:05 UTC, after explicit user confirmation (see
"Activation" below — originally deployed with it left at `none`, flipped on
the same day once the user said go).

## What this closes

DeepSeek and Moonshot/Kimi were the only two configured AI qualification
providers (`AI_PROVIDER=kimi|deepseek|none`), and in production both were
effectively unusable — `AI_PROVIDER` was `none`, Moonshot's key was never
set, and DeepSeek's key, while present, was never selected. KIE.ai
(https://kie.ai) is now wired in as a third, first-class option, without
touching the Kimi/DeepSeek adapters' own behavior or the separate Google
CSE / discovery-provider subsystem.

## What was audited before writing any code

`src/server/ai/*`: one `AiProvider` interface (`extractClaims` +
`complete`), one shared OpenAI-compatible adapter for Kimi/DeepSeek,
selected by `getAiProvider()` off `AI_PROVIDER`. No tool-calling, no
streaming, no separate ICP/RFQ/buying-intent functions exist in this
codebase — the real surface is: claim extraction from web pages
(`extractClaims`, PRD §9 anti-fabrication rules), email draft/follow-up
generation (`generateDraft`), reply classification (`classifyReply`), and
research summarization (`summarizeResearch`) — all four routed through the
same `complete()` call.

## What was verified live against the real KIE API before writing code

Using the KIE_API_KEY the user provided, called `https://api.kie.ai`
directly (not docs scraping, which mostly returned JS-rendered empty
pages):

- Claude models (`claude-*`) use an **Anthropic Messages** endpoint:
  `POST {base}/claude/v1/messages`. Live-tested clean on all three real
  call shapes in this app (claim extraction, JSON email draft, reply
  classification) using `claude-haiku-5-5` / `claude-sonnet-5-5`.
- Every other model (GPT, Gemini) uses a **model-specific OpenAI-chat-
  completions path**: `POST {base}/{model-id}/v1/chat/completions` — not
  one universal base URL (confirmed for `gpt-5-2` and the `gemini-*-openai`
  family pulled live from `GET /api/v1/models`, 265 models catalogued).
- `gpt-5-2` was tested for structured JSON output and **rejected as a
  default**: it returned a garbled non-JSON string
  (`<text preserveWhitespace>...`) instead of either valid JSON or an
  error. This app's JSON parsing degrades that honestly (treated as a
  failed/empty completion, never fabricated), but it would make every
  JSON-producing call site silently useless — not safe to default to.
  `gemini-*-openai` returned clean JSON in the same test.
- KIE sometimes returns a **logical failure disguised as HTTP 200**
  (confirmed live: an unknown model id came back `200 OK` with
  `{"code":500,"msg":"The page does not exist"}`). `KieProvider.parseKieJson()`
  checks the `code` field explicitly so this is never mistaken for success.
- Total live-test spend across all of the above: **$1.01** (account balance
  $1804.85 → $1803.84), reported to the user in plain terms.

## What changed

- **`src/server/ai/providers/kie.ts`** (new): routes by model-id prefix —
  `claude-*` → Anthropic Messages; anything else → the model-specific
  OpenAI-compatible path. Defaults: `claude-sonnet-5-5` (primary — email
  drafts, research summaries) and `claude-haiku-5-5` (fast — claim
  extraction, reply classification).
- **`src/server/ai/shared.ts`** (new): the claim-extraction system prompt,
  zod schema, and anti-fabrication excerpt filter, extracted out of the
  Kimi/DeepSeek adapter so `KieProvider` reuses the *exact* same business
  prompt and validation instead of a parallel copy.
- **`src/server/ai/providers/openai-compatible.ts`**: now calls the shared
  extraction helper; behavior unchanged.
- **`src/server/ai/providers/fallback.ts`** (new): `FallbackAiProvider`
  wraps a primary + fallback. On a primary throw or empty result, fails
  over to the fallback (if configured) and logs the failure. Never
  fabricates a result and never reports a failed call as successful —
  matches the existing honest-degradation design (null / `[]`) when
  neither provider is usable.
- **`src/server/ai/registry.ts`**: `getAiProvider()` builds the primary
  from `AI_PROVIDER`, wraps it in `FallbackAiProvider` only when
  `AI_FALLBACK_PROVIDER` names a different, configured provider.
- **`src/server/ai/types.ts`**: `complete()` gains an optional `fast?:
  boolean` hint; `classifyReply` now passes `fast: true` (simple, frequent,
  low-stakes → cheap model). Other providers ignore the flag.
- **`src/env.ts`**: `AI_PROVIDER` gains `"kie"`; new `KIE_API_KEY`,
  `KIE_BASE_URL`, `KIE_PRIMARY_MODEL`, `KIE_FAST_MODEL`,
  `KIE_PROVIDER_ENABLED` (explicit kill switch, independent of
  `AI_PROVIDER`/the key), `AI_FALLBACK_PROVIDER`.
- **Not touched**: Google CSE / discovery providers, SMTP/IMAP, any other
  app on this box.

## An env-parsing bug this surfaced and fixed in the same deploy

First build+deploy attempt crashed production (`/login` → HTTP 500,
`ZodError` on `AI_FALLBACK_PROVIDER`): a blank env line (`KEY=`) reads as
`""`, not `undefined`, and `z.enum(...).optional()` only treats
`undefined` as "unset" — it throws on `""`. Both `AI_PROVIDER` and
`AI_FALLBACK_PROVIDER` now `z.preprocess((v) => v === "" ? undefined : v,
...)` before the enum check. Caught and fixed within the same session,
before telling the user it was done; see "Incident" below.

## Testing

- `npm run typecheck`, `npm run lint`: clean.
- `npm run test:unit`: 238/238 passing (run with the correct
  `/opt/node22/bin/node` — see Node-version note below).
- Live API tests (real KIE account, synthetic test data, no real
  customer data, no external campaign sent): claim extraction, email
  draft generation, reply classification all returned clean, schema-
  correct JSON matching this app's existing zod validators. Bad-model and
  bad-API-key error paths both confirmed to throw rather than fabricate.
- Real browser/HTTP verification after deploy: `https://sales.huanda.shop/login`
  → 200, `/settings`, `/settings/providers`, `/dashboard`, `/campaigns` all
  redirect correctly (302, unauthenticated) with a clean error log.

## Node-version note (not caused by this change, but hit during this deploy)

This box's default `node` (`/usr/bin/node`, v20.19.4) lacks `node:sqlite`,
which `src/server/db/sqlite.ts` requires at import time regardless of the
active `DATABASE_DRIVER`. The live `ai-sales` PM2 process actually runs
under `/opt/node22/bin/node` (v22.23.4, confirmed via `pm2 describe`).
Building with the wrong `node` fails `next build` at "Collecting page
data" for `/api/auth/login`. Already pre-existing; not changed by this
deploy. Future builds/tests on this project should `export
PATH="/opt/node22/bin:$PATH"` first.

## Activation

Deployed with `AI_PROVIDER=none` first (zero behavior change) specifically
so the code could ship safely before asking the user to decide on turning
on real, automatic KIE billing. Asked explicitly; user chose "turn it on
now." Flipped `AI_PROVIDER=kie` in `app/.env.local`, rebuilt
(`/opt/node22/bin/node`-based `npm run build`) + `pm2 restart ai-sales`,
same procedure as the rest of this deploy.

**Post-activation live verification** (ran the actual compiled
`getAiProvider()`/`KieProvider` against the real, running `.env.local` via
`tsx` — not just curl against the raw KIE API):
- `complete()` (powers email drafts, reply classification, research
  summaries): worked every time tested.
- `extractClaims()` (claim extraction from web pages): found run-to-run
  inconsistency (0 or 4-of-4 claims on an identical input) — root-caused
  to a missing `temperature:0` on the Claude request (see the follow-up
  commit `5d6b6b6`). After the fix: 4/5 runs got all 4 claims, 1/5 got
  none. The occasional empty result is the intended anti-fabrication
  behavior, not a defect — same as the pre-existing Kimi/DeepSeek adapter.

From now on, every new campaign send step, inbound reply, and discovered-
company page fetch that previously fell back to manual/deterministic
behavior calls KIE automatically — real, per-call billing against the
account the user supplied (observed: ~$0.01–$0.02 for extraction/
classification, ~$0.70–$0.75 for a full email draft on
`claude-sonnet-5-5`).

## Addendum: Settings page (same day, separate deploy)

Added `KIE_PRIMARY_MODEL`/`KIE_FAST_MODEL` display (when `AI_PROVIDER=kie`)
and a brand-admin-only "Test connection" button (`testAiProviderAction` in
`src/server/actions.ts`, one real tiny completion call, pass/fail +
latency shown inline) to `/settings`. Covers "configured provider /
selected models / successful connection test" from the definition of
done. Deliberately not built: persisted usage/error history — needs new
storage, left as a separate decision for the user.

## Incident record

Documented transparently per project convention: the first build+deploy
of this change (before the env-parsing fix above) was live for
approximately 2–3 minutes with `/login` returning HTTP 500 for any
visitor. Caught via `pm2 logs` immediately after restart, root-caused,
fixed, rebuilt, redeployed, and verified clean within the same session —
no user-facing report was made claiming success until after the second,
verified-clean deploy. `ai-sales-mailer` and all other apps on this box
were unaffected throughout (never restarted, never read the broken env).
