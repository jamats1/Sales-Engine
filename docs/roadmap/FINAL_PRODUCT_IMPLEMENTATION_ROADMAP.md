# Final Product Implementation Roadmap — AI Sales OS

Master backlog synthesized from the 2026-12-01 three-stream audit. Every item below is
real — each traces to a specific finding in `docs/architecture/`, `docs/product/`,
`docs/ux/`, or `docs/development/`. Nothing here has been implemented; this is the
agreed-architecture step the original audit asked for, before any coding begins.

Priority key: **P0** critical blocker · **P1** required for a genuinely complete product
· **P2** important improvement · **P3** future enhancement.

---

## P0 — Critical

### 1. Run the discovery job pipeline as a persistent background service
- **Status:** code exists and is well-built (lease claiming, exponential backoff,
  terminal failure state); not deployed as a service.
- **Evidence:** `src/server/jobs/runner.ts`; `ai-sales-mailer`'s actual script
  (`scripts/email-worker.ts`) never imports it (confirmed by grep, zero hits).
- **Dependencies:** none.
- **Complexity:** Low — one new PM2 entry (`npm run worker`), one `deploy.sh` update.
- **Risk:** Low — additive process, doesn't touch the other two.
- **Expected outcome:** discovery jobs survive a dropped request/SSH session instead of
  only running inline or via manual CLI.
- **Acceptance criteria:** a discovery job submitted via the UI completes even if the
  browser tab/request that triggered it is closed immediately after; `pm2 list` shows a
  third persistent process; a deliberately-failed job reaches `failed` status after
  `maxAttempts` rather than retrying forever or vanishing.

### 2. Add Orders / won-lost / revenue tracking
- **Status:** missing entirely — no `orders` table anywhere in the 61-table schema.
- **Evidence:** `docs/architecture/DATABASE_AND_DOMAIN_MODEL.md` §"Quotation → Order",
  `docs/product/FINAL_PRODUCT_REQUIREMENTS.md` §F.
- **Dependencies:** none technically, but this is the anchor for items 8 and 14 below.
- **Complexity:** Medium — new table + migration + minimal UI to mark an opportunity
  won/lost with a value.
- **Risk:** Low — additive, no existing data touched.
- **Expected outcome:** the platform can finally answer "did this produce a sale, and
  for how much" for any opportunity.
- **Acceptance criteria:** marking an opportunity "Won" creates an `orders` row with a
  value and timestamp; Analytics can sum closed revenue by brand/period without a
  manual query.

---

## P1 — Required for a complete product

### 3. Fix the Inbox/Sent breadcrumb + title bug
- **Status:** confirmed root cause, not fixed.
- **Evidence:** `UX_UI_AUDIT.md` finding 5 — `app-shell.tsx`'s `TITLES` lookup has no
  entry for `/inbox` or `/sent`.
- **Dependencies:** none. **Complexity:** trivial (2 lines). **Risk:** none.
- **Expected outcome / acceptance criteria:** both pages show their own name in the
  breadcrumb and browser tab, matching every other screen.

### 4. Refresh the 6 stale browser-test assertions
- **Status:** confirmed as test-text drift, not product bugs (app verified working by
  hand in every failing case).
- **Evidence:** `UX_UI_AUDIT.md` §0.3 — `login`, `contacts`, `pipeline`, `awards`,
  `segments`, `signals` all fail on an outdated heading string.
- **Dependencies:** none. **Complexity:** Low. **Risk:** none.
- **Expected outcome:** `npm run test:browser` stops producing false "something's
  broken" signals during future work.
- **Acceptance criteria:** 17/17 passing.

### 5. SendGrid webhook signature verification
- **Status:** stubbed (stored, not cryptographically verified) — carried forward from
  prior session memory, not re-tested at the code level this pass.
- **Evidence:** prior memory ([[ai-sales-credential-blockers]]-adjacent finding);
  `AI_AND_AGENT_ARCHITECTURE.md` §Security.
- **Dependencies:** none. **Complexity:** Low-medium (one provider branch).
- **Risk:** Currently low exposure (fails safe/stored-for-review, not silently
  accepted) but should still be closed.
- **Acceptance criteria:** an unsigned/forged SendGrid webhook payload is rejected the
  same way the other three providers' webhooks already are.

### 6. Add AI-expenditure tracking
- **Status:** missing — no `usage`/`cost` code tied to AI calls anywhere in
  `src/server/`, confirmed by the product-gap pass.
- **Evidence:** `TOKEN_AND_COST_OPTIMIZATION.md` §"Production AI spend";
  `provider_attempts` table already logs every call but not its cost.
- **Dependencies:** none. **Complexity:** Low (extend an existing table/wrapper).
- **Risk:** Low.
- **Expected outcome:** the business can see what AI is actually costing per brand per
  feature, today that's completely invisible.
- **Acceptance criteria:** Analytics shows AI spend broken down by business and by
  calling feature (scoring / personalization / classification) for a real time period.

### 7. WhatsApp channel-abstraction layer (schema only — see item 10 for the channel itself)
- **Status:** missing — email is the only channel, and campaign/contact/suppression
  code is written directly against it rather than through an interface.
- **Evidence:** `DATABASE_AND_DOMAIN_MODEL.md` §"one identity across channels";
  `FINAL_PRODUCT_REQUIREMENTS.md` §D.
- **Dependencies:** none, but **must happen before** item 10, not after — retrofitting
  this once WhatsApp-specific code exists is strictly harder.
- **Complexity:** Medium-high (new `conversations`, `whatsapp_messages`, consent/opt-in
  tables; a channel-aware version of the existing reply→opportunity ingestion logic).
- **Risk:** Low if built as new tables alongside the existing ones (no retrofit of
  `email_threads`).
- **Acceptance criteria:** the abstraction exists and is exercised by email alone
  (i.e., email's own identity/suppression logic is provably unchanged) before any
  WhatsApp-specific code is written against it.

### 8. Database driver de-duplication (SQLite vs. Supabase)
- **Status:** two complete, independently-maintained ~125KB implementations of the same
  interface — "the biggest single source of future dev-time cost" per the audit.
- **Evidence:** `CURRENT_STATE_ARCHITECTURE.md` §"Database driver layer" (grade E).
- **Dependencies:** none, but touches everything — sequence this deliberately, not
  as a side effect of an unrelated feature.
- **Complexity:** **High** — this is the largest single item in the whole backlog.
- **Risk:** Medium-high if done as a big-bang rewrite; low if done incrementally (e.g.,
  generate the SQLite test driver's shape from the Supabase one, or introduce a shared
  query layer one repository method at a time).
- **Expected outcome:** new features get written once, not twice; dev/prod parity bugs
  stop being possible by construction.
- **Acceptance criteria:** defer writing detailed acceptance criteria until the user
  picks an approach (big-bang vs. incremental) — this is a scope decision, not a sizing
  question, and belongs in a separate planning conversation before any code is touched.

---

## P2 — Important improvements

### 9. Information architecture consolidation
24 flat nav items → 8 named hubs (`PROPOSED_INFORMATION_ARCHITECTURE.md`). Frontend-only,
no backend dependency. **Needs 3 naming decisions from the user first** (Targeting vs.
ICP Segments, Integrations vs. Providers & Budget, Project Scope vs. Business
Management — see that doc's "Confirm before implementing" section) — don't guess these.

### 10. WhatsApp — the actual channel (connect, templates, send/receive)
Depends on item 7. Meta Business verification, phone number, template pre-approval
required before any message can send — these are Meta's rules, not an estimate. Build
into the already-reserved, currently-disabled "Channels" nav slot
(`app-shell.tsx`, `soon: true`). **Biggest single new feature in this roadmap** — treat
as its own release, not a line item squeezed into the current one (see "Releases"
below).

### 11. Settings → Providers & Budget progressive disclosure
Collapse ~20 provider rows to one line each by default, detail behind an expand. Pure
client-side layout change, no backend/data-model change. See `REDESIGN_WIREFRAMES.md` §1.

### 12. Business-level usage/billing caps
Only per-campaign `dailyLimit` exists today; no tenant-level spend/usage ceiling.
`FINAL_PRODUCT_REQUIREMENTS.md` §A. Natural pairing with item 6 (AI-cost tracking) —
build the cap on top of the same cost data once it exists.

### 13. Contact seniority/decision-maker normalization
Role is still free text. Unchanged since the prior gap audit
([[ai-sales-pipeline-gap-audit]]), re-confirmed this pass.

### 14. Quotation builder UI + per-opportunity detail page
The `Quotation` table exists; there's still no UI to build one, and no opportunity has
its own detail page (only a link from the Inbox thread view). More valuable once item 2
(Orders) exists to anchor the full RFQ → Quotation → Order chain in one place.

### 15. Three project-specific skills (recommended, not built)
`ai-sales-schema-audit`, `ai-sales-campaign-domain`, `ai-sales-deploy-safety` — see
`docs/development/SKILLS_AND_SUBAGENTS_PLAN.md` for full spec. Low cost, build whenever
convenient; not urgent.

### 16. AI layer: model-selection-by-task, prompt versioning, eval dataset
Genuine gaps in `registry.ts`/`providers/`; additive, doesn't block anything else.

### 17. Observability: correlate PM2 restart counts against deploy frequency
125/23 restarts on the two live processes are likely just deploy-frequency noise, but
nobody has actually checked. Cheap to verify, worth doing before scaling traffic.

---

## P3 — Future enhancements

- Autonomous AI reply drafting + objection handling in the inbox (classification exists,
  drafting doesn't — partly blocked on the still-unverified AI credential status anyway).
- True cross-campaign/segment performance-based reallocation (today: safety-net
  auto-pause only, by the user's own prior explicit choice — revisit only if raised again).
- Automated accessibility scan (axe-core via Playwright — nearly free to add, Playwright
  already present).
- Responsive/mobile testing (desktop-first is plausibly correct for an internal sales
  tool, but that's the user's call to confirm, not an assumption to bake in).
- Query efficiency/indexing review — needs `EXPLAIN ANALYZE` against production data,
  which wasn't run during this audit; a deliberate follow-up, not a finding.
- Research-refresh as its own scheduled job (today: discovery jobs are re-runnable, but
  no distinct "refresh stale research" cadence was confirmed).

---

## Out of scope for this roadmap, flagged separately

**Huanda.shop cron jobs (different project, same server) pass a bearer token in
plaintext on the command line**, visible to anything reading `crontab -l`/`ps` on this
box. Not an AI Sales item — raised here only so it isn't lost. Needs the user's explicit
go-ahead before touching, since it's outside this project.

---

## Releases — the shortest realistic path to "genuinely complete"

**Release 1 — complete core platform, no WhatsApp.** P0 items 1-2, P1 items 3-8. This
is the smallest set of changes that closes every gap in the email-only sales lifecycle:
reliable discovery, a real revenue/close record, a closed security stub, real AI-cost
visibility, and the dual-driver debt addressed (at minimum, acknowledged and sequenced,
even if tackled incrementally rather than all at once). Everything in P2/P3 improves the
product but doesn't block calling it "done" for this release.

**Release 2 — WhatsApp / omnichannel.** Item 10, built on top of item 7's abstraction
layer. Deliberately separate: it has its own external approval dependencies (Meta
Business verification, template review) that are outside this team's control and
shouldn't gate Release 1's completion.

P2/P3 items can be picked up opportunistically in either release based on what's
touched anyway (e.g., do item 9's IA consolidation whenever someone's already in the
nav component for another reason) rather than being scheduled as their own phase.
