# Target System Architecture — AI Sales OS

Synthesis of the 2026-12-01 three-stream audit (`CURRENT_STATE_ARCHITECTURE.md`,
`DATABASE_AND_DOMAIN_MODEL.md`, `AI_AND_AGENT_ARCHITECTURE.md`, `FINAL_PRODUCT_REQUIREMENTS.md`,
`PRODUCT_GAP_ANALYSIS.md`, `UX_UI_AUDIT.md`, `PROPOSED_INFORMATION_ARCHITECTURE.md`,
`REDESIGN_WIREFRAMES.md`, `CLAUDE_CODE_WORKFLOW.md`, `SKILLS_AND_SUBAGENTS_PLAN.md`,
`TOKEN_AND_COST_OPTIMIZATION.md`). This is not a rewrite — the audit found a mostly sound
modular-monolith Next.js app with real reliability engineering already in place in most
places that matter. The job here is to name the specific gaps worth closing, not to
redesign what's already working. **Nothing in this document has been implemented.**

## 1. High-level architecture (current, confirmed real)

```mermaid
flowchart TB
    subgraph Client
        Browser[Browser — Next.js app router UI]
    end
    subgraph Server["Next.js app (PM2: ai-sales)"]
        API[API routes / Server actions]
        Jobs[Job pipeline — jobs/runner.ts\nreal retry+backoff, NOT continuously run]
        AI[AI provider registry\nKIE -> fallback chain]
    end
    subgraph Mailer["PM2: ai-sales-mailer (scripts/email-worker.ts)"]
        Send[Campaign send loop]
        Sync[Inbound IMAP sync]
        Health[Hourly campaign health/auto-pause]
    end
    subgraph DB["Supabase / PostgreSQL"]
        RLS[(61 tables, RLS + composite-FK\nbrand isolation)]
    end
    subgraph Ext[External providers]
        Tavily[Tavily / Wikidata / Google CSE]
        KIE[KIE.ai]
        SMTP[SMTP/IMAP mailboxes]
    end
    Browser --> API
    API --> RLS
    API -. inline, not queued .-> Jobs
    Jobs --> Tavily
    AI --> KIE
    Mailer --> RLS
    Send --> SMTP
    Sync --> SMTP
```

The dotted line is deliberate — it's the one real gap in this diagram (§8 below).

## 2. Frontend architecture — keep as-is, reorganize navigation only

Next.js 15 / React 19 app router, Tailwind, consistent component language already in
place (confirmed by real screenshots, not assumed). **No visual redesign warranted.**
The one real change: consolidate 24 flat nav items into the 8-hub grouping in
`PROPOSED_INFORMATION_ARCHITECTURE.md`, and apply the progressive-disclosure pattern in
`REDESIGN_WIREFRAMES.md` to Settings → Providers & Budget. Both are frontend-only changes
— no API or schema change required.

## 3. Backend architecture — keep the modular monolith

No microservice split is justified by anything found. The codebase already separates
concerns cleanly by domain folder (`server/{db,ai,email,jobs,aqc,pipeline,scoring,
discovery,contacts,matching}/`). The one structural gap: no channel-abstraction layer
beneath email (§7). Introduce that as a new module (`server/channels/`), not as a
service split.

## 4. Database — ERD is in `DATABASE_AND_DOMAIN_MODEL.md`; two real schema additions needed

| Current | Proposed | Reason | Complexity | Risk | Benefit | Urgency |
|---|---|---|---|---|---|---|
| No `orders` table; "won/lost"+revenue, if tracked at all, lives as a loose field on `commercial_opportunities` | Add `orders` table (FK to `commercial_opportunities`, line items if needed, status, closed value, closed_at) | Every other feature in this product exists to produce a sale; the system currently cannot record that one happened | Medium — new table + migration + UI | Low (additive, no existing data touched) | High — unblocks revenue reporting, conversion-rate BI, "did this actually work" for the whole platform | **P0** |
| No channel-agnostic identity/conversation layer; `email_threads`/`email_messages` are email-specific by schema | Add `conversations` (contact_id, brand_id, channel enum) sitting above today's email tables; new `whatsapp_messages` mirroring `email_messages`'s soft-FK pattern; separate WhatsApp consent/opt-in table (not reusing `email_suppressions` — different legal basis) | Needed before WhatsApp can be built without duplicating suppression/identity logic per channel | Medium-high | Low if done as new tables alongside existing ones (no retrofit of `email_threads`) | High, but only once WhatsApp is actually wanted | **P1** — do this *before* any WhatsApp code, not after |

Everything else in the schema (RLS, composite-FK brand isolation, ICP/scoring,
campaign/suppression, RFQ/quotation chain) is graded **A** or working-as-designed by the
audit — no schema change recommended there.

## 5. Business isolation — no change, already strong

RLS (14/25 migrations) independently verified against live JWTs, reinforced by
composite foreign keys that make a cross-brand reference structurally impossible even if
RLS were ever misconfigured (`DATABASE_AND_DOMAIN_MODEL.md`). This is a genuine
defense-in-depth pattern worth preserving exactly as-is in any future schema work —
new tables (orders, conversations, whatsapp_messages above) should follow the same
`(id, brand_id)` composite-FK convention, not just add RLS alone.

## 6. AI orchestration — extend the existing registry, don't build a new orchestration layer

| Current | Proposed | Reason | Complexity | Risk | Benefit | Urgency |
|---|---|---|---|---|---|---|
| One `AiProvider` interface, real primary→fallback chain, honest degradation, `provider_attempts` logs every call | Add a thin cost-tagging wrapper (business + calling feature) around existing calls, feeding a new Analytics panel | Production AI spend is currently *not measured at all*, not just "not separated from dev" | Low — the logging table already exists, this is a tagging + read-side addition | Low | High — real visibility into running cost | **P1** |
| One model used regardless of task complexity; no prompt versioning or eval dataset | Add model-selection-by-task and prompt versioning incrementally inside `registry.ts`/`providers/` | Genuine gaps, but additive — doesn't block anything else | Medium | Low | Medium | **P2** |
| 12 candidate "agents" proposed in the original ask | Keep 11 of them as deterministic code + single AI calls (already correct as built); the one real candidate for an actual multi-step agent is a future WhatsApp conversation handler, if/when WhatsApp ships | Avoids the "agent for every feature" trap the audit was explicitly asked to avoid | N/A (recommendation) | N/A | Avoids future complexity debt | Informational — no action needed now |

AQC (`autopilot.ts`) is the one place already built as a genuine bounded-autonomy
loop with human escalation — treat it as the house style for any future agent, not as
something needing a rewrite.

## 7. Communication architecture — add the abstraction before adding the channel

```mermaid
flowchart LR
    Contact[contacts — existing, channel-agnostic identity]
    Conv["conversations (NEW)\ncontact_id, brand_id, channel"]
    EmailMsg[email_messages — existing]
    WaMsg["whatsapp_messages (NEW)"]
    Opp[commercial_opportunities / RFQs — existing]
    Contact --> Conv
    Conv --> EmailMsg
    Conv --> WaMsg
    EmailMsg --> Opp
    WaMsg -. same ingestion pattern as opportunities.ts .-> Opp
```

UI side (per `PROPOSED_INFORMATION_ARCHITECTURE.md`): one Inbox with a channel badge per
row, not a second "WhatsApp Inbox." The disabled "Channels" nav placeholder (`soon: true`
in `app-shell.tsx`) is already reserved for the connection/consent/template-management
surface — build into that slot, don't invent a new one.

WhatsApp-specific platform constraints (Meta, not a design choice): template messages
need pre-approval; the recipient must have affirmatively opted in — a phone number
existing in the CRM is not consent; webhook payloads are signed (`X-Hub-Signature-256`)
and should reuse the HMAC-verification pattern already proven in the email webhook
route; billing is per-conversation past a free tier.

## 8. Background job architecture — the single highest-leverage fix in this whole audit

| Current | Proposed | Reason | Complexity | Risk | Benefit | Urgency |
|---|---|---|---|---|---|---|
| `jobs/runner.ts` has real lease-based claiming + exponential backoff + terminal `failed` state, but nothing calls `runWorkerLoop` continuously in production — discovery only runs inline on an HTTP request or a manual CLI script | Add a third PM2 process (`npm run worker` → `scripts/worker.ts` → `runWorkerLoop`), alongside the existing `ai-sales` and `ai-sales-mailer` | The reliability code already exists and is well-built; it's simply not deployed as a service | **Low** — no new code, just a PM2 entry + deploy-script update | Low — additive process, doesn't touch existing ones | High — closes the biggest availability gap found in the entire audit | **P0** |

## 9. Event architecture — don't build an event bus

No formal pub-sub exists today; state changes happen via direct function calls + DB
writes into `*_events` audit tables (`opportunity_events`, `tender_events`, etc.). **This
is the right size for a monolith at this scale.** Building an event bus because the
original spec listed event names would be the "microservices because we're growing"
mistake the audit was explicitly told to avoid. Revisit only if a real cross-module
reactive need shows up (e.g., "notify Slack when an RFQ is created") — at that point a
lightweight in-process dispatcher is the right next step, not a message broker.

## 10. CRM and sales lifecycle — one gap closes most of the chain

Per `DATABASE_AND_DOMAIN_MODEL.md`'s walkthrough, every transition from Discovery through
Quotation is schema-connected and largely working. The chain breaks at exactly one point:
**Quotation → Order/Revenue (missing, see §4)**. The weakest *UI* link (not schema) is
that no opportunity has its own detail page — the only surfaced link today is from the
Inbox thread view. A Quotation-builder UI and a per-opportunity detail page are both P1/P2
product work once the Orders table above exists to anchor them.

## 11. Security architecture — one real stub, one unrelated finding

- RLS/tenant isolation: **A**, see §5 — no action.
- Webhook signature verification: sound pattern overall; **SendGrid's specific branch is
  still stubbed** (carried forward from prior memory, re-confirmed not re-tested in code
  this pass) — close this, it's small and well-understood.
- Credentials: Google CSE / DeepSeek / Moonshot still unverified as of this audit (not
  re-tested to avoid spending on live calls unnecessarily) — re-check before relying on
  AI personalization/classification being "live."
- **Unrelated to AI Sales, same server:** two huanda.shop cron jobs pass a bearer token
  in plaintext on the command line (visible via `crontab -l`/`ps`). Not part of this
  roadmap (different project), but flagged for the user to fix separately, the same way
  `backup-db.sh` already reads its DB URL from `.env.local` instead of hardcoding it.

## 12. Analytics architecture — extend, don't replace

`src/app/(app)/analytics` already exists and is real. Add to it, rather than building a
separate "development efficiency dashboard": AI cost/spend tagged by business and
feature (§6), and — once §4's Orders table exists — real conversion-rate and revenue
reporting. Development-time metrics (tokens, tool-calls, rework per task) are already
captured by Claude-Mem's own work-view (installed globally this session) — reuse it
rather than building a second bespoke system for the same data.

## 13. Development and deployment architecture — mostly good, needs an index

`app/scripts/deploy.sh`'s snapshot → build → health-check → auto-rollback pattern is real
and sound — no change recommended. Nightly DB backups and the weekly campaign ramp-up are
confirmed live via `crontab -l`. The one real gap was a missing project-level `CLAUDE.md`
pointing at the 35+ existing `docs/deployment/*.md` phase reports — **this has been
created as part of this audit** (`/root/var/www/nextjs/ai-sales/CLAUDE.md`). Three
project-specific skills are recommended (not built — per the audit's own rule) in
`docs/development/SKILLS_AND_SUBAGENTS_PLAN.md`: a schema-audit skill (avoids reading the
wrong database driver), a campaign-domain skill (encodes the `campaign.status` lifecycle
trap), and a deploy-safety skill (encodes which code changes require a mailer restart).
