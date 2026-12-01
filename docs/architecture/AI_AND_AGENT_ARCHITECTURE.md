# AI & Agent Architecture, Background Jobs, Reliability, Security, WhatsApp Backend Design

## Should these 12 be independent agents?

The spec proposes 12 candidate "agents." Evaluated against what's actually implemented today — an agent (multi-step, tool-using, its own loop) is a materially different thing from a single structured AI call wrapped in deterministic code, and most of this list is, correctly, the latter:

| Candidate | Verdict | Why |
|---|---|---|
| 1. Research Agent | **Deterministic pipeline, not an agent** | `src/server/discovery/providers/*` — each provider (Tavily, Wikidata, CSE, team-page scraper) is a bounded, single-purpose fetch+parse step orchestrated by `jobs/pipeline.ts`. No multi-step reasoning loop exists or is needed here. |
| 2. Company Qualification Agent | **Deterministic + AI call, not an agent** | `src/server/scoring/fitScore.ts` (per prior memory) is explainable weighted scoring with an AI-assisted evidence step, not an autonomous loop. |
| 3. Contact Intelligence Agent | **Deterministic, not an agent** | Role/seniority is still free text per prior memory — there isn't yet enough structure here to even call it an AI task, let alone an agent. |
| 4. Product Matching Agent | **Single AI call, not an agent** | `company_product_matches` + matching code is a classification task against a known catalog, not open-ended reasoning. |
| 5. Campaign Strategy Agent | **Missing / not an agent** | Nothing in the code chooses strategy autonomously; campaign setup is human-driven today. True cross-campaign reallocation is the acknowledged biggest gap (prior memory, Stage 7) — if ever built, it's a deterministic optimizer against metrics, not an "agent." |
| 6. Email Generation Agent | **Single AI call, not an agent** | `src/server/email/ai.ts` — one-shot generation per message, not iterative. |
| 7. WhatsApp Conversation Agent | **N/A yet; if built, this is the one real candidate for an agent** | Not implemented. A WhatsApp sales conversation (handling objections, multi-turn negotiation toward an RFQ) is the one capability on this list that plausibly needs actual multi-step, tool-using reasoning rather than a single classify-and-respond call — flag as the one to design carefully rather than default to "just another AI call." |
| 8. Inbox Classification Agent | **Single AI call, not an agent** | `classifyReply()` (per prior memory) is one structured call with a confidence score — correctly scoped as-is. |
| 9. RFQ Extraction Agent | **Single AI call, not an agent** | Structured extraction from a known message, not multi-step. |
| 10. Sales Opportunity Agent | **Deterministic, not an agent** | `pipeline/opportunities.ts`'s `createOrAdvanceOpportunityFromReply` (per prior memory) is explicitly rule-based ("never duplicating, never regressing stage, never inventing structured data from free text") — this is exactly right as deterministic code, not an AI agent, and should stay that way. |
| 11. Autonomous Quality Control Agent | **Closest existing thing to a real "agent," already built** | `src/server/aqc/autopilot.ts` genuinely loops over records, classifies, and takes bounded autonomous action with explicit human escalation for contradictions (`autopilot.ts:63,140`) — if the spec wants a template for "what a real agent looks like here," this is it. |
| 12. Business Intelligence Agent | **Deterministic reporting, not an agent** | `src/server/ai/business-intelligence.ts` (6,536 bytes) exists; scope suggests report generation from real metrics, not autonomous action. |

**Conclusion: build at most one new "agent" (WhatsApp conversation handling, if/when WhatsApp ships) and keep everything else as deterministic code with bounded AI calls.** The spec's own warning ("avoid creating an agent for every feature") is correct and the current codebase already mostly follows it — the risk is adding agent-shaped complexity where a plain function call has been working fine.

## AI provider gateway — what exists vs. what the spec asks for

`src/server/ai/registry.ts` + `providers/{kie,openai-compatible,fallback}.ts` already give you: provider abstraction (one `AiProvider` interface), a real primary→fallback chain with honest degradation (never fabricates success), and real HTTP timeouts. `provider_attempts` (table, `supabase/migrations/0003_provider_engine.sql:45-48`) logs every provider call for cost/usage accounting — this already covers "usage tracking" from the spec's wishlist.

**Not yet present:** model selection by task complexity (one model is used regardless of task difficulty), prompt versioning, an evaluation dataset, and cost *budgets* (the logging exists; a budget/alert on top of it doesn't). These are genuine gaps (grade **F**) but are additive, not blocking — don't build a "central AI orchestration layer" rewrite to get them; they can be added to the existing registry/fallback pattern incrementally.

**KIE.ai reliability:** the code treats it correctly — real timeouts, typed errors, honest fallback. Whether a second *production-grade* provider is actually needed depends on KIE's real-world uptime, which isn't something this code audit can measure; that's an operational question (check KIE's own status history / your own error logs) rather than an architecture one.

## Background jobs, events, reliability

- **The per-job reliability logic is genuinely solid**: `src/server/jobs/runner.ts` implements lease-based claiming and real exponential backoff (`runner.ts:6,25-27`: `BASE_BACKOFF_SECONDS * 2^(attempts-1)`), with an explicit `failed` terminal state after `maxAttempts` is exhausted (`runner.ts:37`) — this is a textbook retry/dead-letter pattern, correctly built.
- **The gap is operational, not code quality**: as established in `CURRENT_STATE_ARCHITECTURE.md`, nothing runs `runWorkerLoop` continuously in production — the only PM2 processes are the web app and `email-worker.ts` (campaigns/inbound sync/auto-pause only). This well-built retry machinery currently only fires when a discovery job is triggered inline from a request or a manual script run. **Fix is small and doesn't require new architecture**: add a third PM2 process (`npm run worker`, i.e. `scripts/worker.ts` → `runWorkerLoop`) alongside `ai-sales` and `ai-sales-mailer`. This is the single highest-leverage reliability fix in the whole audit — real code, just not deployed as a service.
- **No formal internal event model exists** (no event bus, no "company discovered"/"RFQ created" pub-sub) — state transitions happen via direct function calls and DB writes (e.g. `opportunities.ts` writing `opportunity_events` rows directly). For a modular monolith at this scale, that's appropriate — **don't build an event bus just because the spec lists event names**; the `*_events` audit tables (`opportunity_events`, `tender_events`, `supplier_registration_events`) already give you an event *log* for each domain without the operational overhead of an event *bus*. Revisit only if a real cross-module reactive need appears (e.g., "when an RFQ is created, also notify a Slack channel" — at that point a lightweight internal dispatcher, not a message broker, is the right size).

## Security

- **RLS and tenant isolation**: see `DATABASE_AND_DOMAIN_MODEL.md` — grade **A**, independently verified against live JWTs, reinforced by composite-FK brand-scoping at the schema level.
- **Webhook signature verification**: the inbound email-webhook route (`src/app/api/email/webhooks/[provider]/route.ts`) does real signature verification (svix-style header parsing, HMAC comparison via `Buffer`, lines ~21-35) and — importantly — **fails safe and honestly**: an unverified webhook is stored for review and marked `processed: false` rather than silently accepted or silently dropped (`route.ts:152`). Prior session memory flagged SendGrid's specific verification path as stubbed; this pass confirms the *route's* overall pattern is sound but did not re-check every individual provider branch — re-verify the SendGrid-specific claim before relying on it.
- **Credentials**: carrying forward from [[ai-sales-credential-blockers]] (dated — re-verify before acting): Google CSE, DeepSeek, and Moonshot credentials were confirmed broken/placeholder as of 2026-11-20. Not re-tested in this pass (would require live API calls this audit's rules discourage spending on unnecessarily) — treat as still-broken until someone re-checks.
- **Incidental finding, out of scope but worth flagging**: this VPS's system crontab (`crontab -l`) runs two unrelated huanda.shop cron jobs with a bearer token passed in plaintext on the command line — visible to any process that can read the crontab or `ps` output. Not an ai-sales issue, but the same user owns both; worth moving that token to an env file read at runtime instead, the same way `backup-db.sh` already reads `SUPABASE_DB_URL` from `.env.local` rather than hardcoding it.

## WhatsApp backend integration — design only (not implemented)

Per the official WhatsApp Business Platform (Meta): sending a template message (the only type allowed to initiate a conversation) requires a **pre-approved message template** and the recipient must have **opted in** — a phone number existing in your CRM is not consent, and Meta can suspend a number for sending unsolicited marketing templates. This is a hard platform constraint, not a design preference.

Recommended shape, consistent with the "one commercial identity, multiple channels" principle from `DATABASE_AND_DOMAIN_MODEL.md`:

1. **Consent/opt-in table**, separate from `email_suppressions` (the two channels have different legal/platform bases for contact — email uses opt-out/suppression, WhatsApp template messaging requires affirmative opt-in first).
2. **Webhook verification from day one** — Meta signs webhook payloads (`X-Hub-Signature-256`); reuse the existing HMAC-verification pattern already proven in the email webhook route rather than inventing a new approach.
3. **Template management as its own concern** — Meta templates need pre-approval and can be rejected/paused independently of your own campaign logic; don't assume a template "exists" without checking its live approval status before sending.
4. **Reuse `contacts` as the identity anchor** (already established as channel-agnostic); add a `whatsapp_messages` table mirroring `email_messages`'s soft-FK pattern, feeding the same `commercial_opportunities`/RFQ pipeline via a channel-aware version of `opportunities.ts`'s ingestion logic rather than a parallel pipeline.
5. **Billing**: Meta charges per conversation (not per message) past a free tier — budget/cost tracking should extend the existing `provider_attempts` usage-logging pattern rather than inventing a separate WhatsApp-only cost system.

None of this was implemented in this audit, per the rules it was run under.
