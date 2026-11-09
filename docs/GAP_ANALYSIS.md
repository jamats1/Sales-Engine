# Gap Analysis — Master Brief v3.0 vs Current System

Date: 2026-11-09
Baseline: main @ Phase A complete (SQLite→Supabase migration verified),
153 companies, fit-1.1.0 scoring, 41 unit + 5 live RLS + 6 browser tests
green. Companion document: docs/RFQ_INSPECTION.md.

Legend: ✅ done · 🟡 partial · ❌ missing · ⛔ explicitly out of scope for now

---

## 1. Stage-by-stage assessment

| Brief stage | Requirement | Current state | Status |
|---|---|---|---|
| 1. Data consolidation | Migrate SQLite → Supabase, reconcile, verify RLS + brand isolation | 1,272 rows migrated; reconciliation 7/7; brand isolation proven with real JWTs (Soley 70 / Huanda 83 / 0 cross-brand); rollback manifest kept. See MIGRATION_REPORT.md. | ✅ |
| 2. Commercial intelligence (ICP) | Per-brand configurable ICP: countries, industries, sub-industries, company types/sizes, buyer profiles, product categories, exclusion criteria; admin-editable without code changes; account research profile with freshness + confidence | Per-brand `targetConfig` JSON (countries, industries, keywords, negative keywords, scoring weights) drives discovery + fit-1.1.0 scoring. No segment model (one flat config per brand), no admin UI for segments, no structured account-research profile (business model, purchasing relevance, projects, expansion/procurement activity), no data-freshness field on companies. | 🟡 |
| 3. Buying signal intelligence | Signal detection across 12 categories with company association, source, dates, confidence, relevance, next action, expiration/freshness | Nothing. No signals table, no monitoring jobs, no news/tender sources. | ❌ |
| 4. Contact & buying committee | Multi-role contact discovery (10 target roles), email verification status, source + verification date, influence, confidence, human research queue, committee map | Nothing. No contacts table. Decision-maker discovery was explicitly deferred. | ❌ |
| 5. Intelligent qualification | Six separate explainable scores (ICP fit, product relevance, buying intent, contact quality, evidence confidence, commercial potential) + MEDDPICC fields per opportunity; unknowns stay unqualified | One composite `fitScore` (fit-1.1.0): ICP fit + buyer-relevance gate + negative keywords + evidence-backed confidence. No intent, contact-quality, or commercial-potential dimensions; no MEDDPICC. | 🟡 |
| 6. Account-based engagement | Account plans (research summary, value prop, channel, next action, follow-up), AI drafts from verified facts, engagement history, per-brand messaging | Nothing. Notes exist per company but no plans, drafts, or engagement log. | ❌ |
| 7. RFQ integration | RFQs from both sites appear in the engine: brand match, company/contact match, opportunity create/update, dedupe, review queue; never alter the RFQ engines | Inspection complete (RFQ_INSPECTION.md): neither site has a public API/webhook; baseline = UTM deep links + manual reconciliation; proposed = small webhook hook in each site's existing `/api` (owner decision). No `rfq_events` table yet. | 🟡 (inspection done, integration not built) |
| 8. Opportunity & deal intelligence | 13-stage pipeline after enquiry: owner, value, margin, close date, stakeholders, objections, competitors, next action, reminders, win/loss | Nothing. No opportunities table. | ❌ |
| 9. Proposal & commercial enablement | Spec/doc retrieval, supplier comparison, checklists, proposal assistance; human approval for prices/margins/terms | Nothing. Out of scope until Stage 8 exists. | ❌ |
| 10. Retention & expansion | Purchase history, repeat-purchase opportunities, CLV/gross profit, re-engagement | Nothing. Depends on Stage 7/8 data. | ❌ |
| 15. Analytics | Per-brand dashboards: market / contact / engagement / commercial intelligence; full journey company→customer | Current dashboard: company counts, status distribution, discovery job results, provider usage. No contact/engagement/commercial metrics (no data sources yet). | 🟡 |
| 16. Technical architecture | Next.js/TS/Supabase + RLS, provider abstraction for AI + discovery, structured AI outputs with provenance + human review, background jobs, secret hygiene | Stack as required. Discovery-provider abstraction exists (csv, wikidata, google-cse). **AI adapter exists** (`server/ai/`: registry + OpenAI-compatible provider for Kimi/DeepSeek, default `AI_PROVIDER=none`, excerpt-bound claim extraction) — but it is not yet used for qualification, contacts, or segments. Job runner exists. Secrets server-side only. | 🟡 |
| 17. Compliance & deliverability | Suppression lists, unsubscribe, bounce processing, consent tracking, retention, rate limits, sender config | Not started. No email sending exists (explicitly deferred). | ❌ (blocked on Phase H) |

### Summary

- **Solid foundation (Stages 1, 16):** multi-brand data layer, RLS-verified
  isolation, evidence/audit trail, dual-driver repo (SQLite dev / Supabase
  prod), provider abstraction for discovery.
- **Gaps cluster in:** structured ICP segments (2), signals (3), contacts
  (4), multi-dimensional scoring (5), engagement (6), RFQ events (7),
  pipeline (8–10), compliance (17).
- **No fabricated capability:** nothing in the codebase claims Stages 3–10
  exist.

---

## 2. Architecture decisions needed (proposed, for owner confirmation)

**AD-1. Segments as data, not config.** Move ICP definition from a single
per-brand `targetConfig` JSON into an `icp_segments` table (many segments
per brand, admin-editable in the UI). `targetConfig` stays as the brand
default/fallback. Discovery jobs and scoring take a `segment_id`.

**AD-2. Six-score qualification model.** Decompose today's single
`fitScore` into a `qualification_scores` structure per brand-company:
`icp_fit`, `product_relevance`, `buying_intent`, `contact_quality`,
`evidence_confidence`, `commercial_potential` — each 0–100 with an
`explanation` and `computed_at`. Composite remains for sorting only.
Intent/contact dimensions stay NULL (unqualified, per brief) until
Stages 3/4 feed them. fit-1.1.0 becomes the implementation of the first
two dimensions; existing scores are preserved and re-mapped, not
discarded.

**AD-3. Extend the existing AI adapter — do not duplicate it.** `server/ai/`
already provides the provider interface (`AiProvider`), a registry
(`AI_PROVIDER=none|kimi|deepseek`, OpenAI-compatible client) and
excerpt-bound claim extraction. Phase C added nothing here on purpose: the
system runs fully deterministically with `AI_PROVIDER=none`. Later phases
extend this same adapter (structured JSON outputs validated by zod,
token/cost logging to `provider_usage`); no second AI system will be built.
Rule unchanged: AI output may **propose**, but every persisted fact requires
a source row.

**AD-4. Signals as first-class, expiring records.** `signals` table with
category enum (the brief's 12), dates, confidence, relevance, next
action, and `expires_at`; a nightly freshness job marks stale signals.
Sources: RSS/news APIs, tender portals, and targeted search — all through
the existing polite-fetch + provider abstraction.

**AD-5. Contacts are separate, verified, human-gated.** `contacts` table
distinct from companies; emails carry `verification_status`
(unknown/found/verified/invalid) and `verified_at`; nothing is marked
verified without a verifier response. A review queue (same pattern as the
existing company review) gates every contact before use.

**AD-6. RFQ events as an inbound, brand-scoped webhook.** One endpoint
`/api/integrations/rfq-events` (shared-secret header, idempotency key)
plus a manual-entry form. Until the sites emit events (owner decision
per RFQ_INSPECTION.md), records flow in via UTM attribution + manual
reconciliation. Matching: exact email → contact; domain → company; else
review queue. Dedupe on `(brand, external_ref)` and
`(brand, email, submitted_at±window)`.

**AD-7. Opportunities reference, never replace, site workflows.** The
pipeline (13 stages per brief) tracks what happens after an RFQ/enquiry;
quotes, invoices and the portal stay on the sites. Human approval
required before any price/margin/commitment field is marked final.

**AD-8. Dev/prod parity preserved.** Every new table ships as migration
0002+ for Supabase **and** SQLite schema update, with RLS policies
(brand-membership pattern from 0001) and dual-driver tests from day one.

---

## 3. Revised database schema (preview — migration 0002, Phase C)

Existing 11 tables unchanged: brands, users, memberships, companies,
brand_companies, sources, company_evidence, discovery_jobs, job_results,
audit_events, provider_usage.

New tables (all with `brand_id` + RLS brand-membership policies, all
writes to audit_events):

```sql
-- Stage 2: ICP segments (admin-managed, many per brand)
icp_segments (
  id uuid pk, brand_id fk, name text, is_active bool,
  countries jsonb, industries jsonb, sub_industries jsonb,
  company_types jsonb, company_sizes jsonb, buyer_profiles jsonb,
  product_categories jsonb, exclusion_criteria jsonb,
  scoring_weights jsonb,           -- per-segment override of brand default
  created_by fk users, created_at, updated_at
)

-- Stage 2: structured account research (1:1 extension of brand_companies)
account_profiles (
  brand_company_id pk fk, business_model text,
  purchasing_relevance text, documented_projects jsonb,
  expansion_activity text, procurement_activity text,
  sourcing_info text, competitor_info text,
  confidence text check (low|medium|high),
  researched_at timestamptz, data_freshness_at timestamptz
  -- every populated field requires matching company_evidence rows
)

-- Stage 3: buying signals
signals (
  id uuid pk, brand_id fk, brand_company_id fk,
  category text check (12 brief categories),
  description text, source_id fk sources,
  published_at timestamptz, detected_at timestamptz,
  confidence text, commercial_relevance text,
  recommended_action text, status text check (active|expired|dismissed),
  expires_at timestamptz
)

-- Stage 4: contacts & buying committee
contacts (
  id uuid pk, brand_id fk, brand_company_id fk,
  full_name text, role text, department text,
  profile_url text, email text,
  email_status text check (unknown|found|verified|invalid),
  influence text, confidence text,
  source_id fk sources, verified_at timestamptz,
  review_status text check (pending|approved|rejected),  -- human gate
  created_at, updated_at
)

-- Stage 5: qualification score decomposition (1:N history per brand_company)
qualification_scores (
  id uuid pk, brand_company_id fk,
  icp_fit int, product_relevance int, buying_intent int,
  contact_quality int, evidence_confidence int, commercial_potential int,
  composite int, explanations jsonb, model text,  -- 'fit-1.1.0' or ai model id
  computed_at timestamptz
)

-- Stage 6: engagement plans & history
engagement_plans (id, brand_id, brand_company_id, value_proposition,
  target_contact_ids jsonb, channel, next_action, follow_up_at, status, ...)
engagement_events (id, brand_id, brand_company_id, contact_id fk,
  channel text check (email|linkedin_manual|call|meeting|website),
  direction text, summary text, occurred_at, logged_by)

-- Stage 7: RFQ events (inbound from sites or manual)
rfq_events (
  id uuid pk, brand_id fk, external_ref text,  -- site-side id; unique per brand
  source text check (webhook|utm|manual),
  company_name text, email text, payload jsonb,  -- raw, never altered
  matched_company_id fk, matched_contact_id fk,
  opportunity_id fk, review_status text check (matched|pending_review|dismissed),
  submitted_at timestamptz, received_at timestamptz
)
unique (brand_id, external_ref)  -- dedupe guard

-- Stage 8: opportunities (13-stage pipeline)
opportunities (
  id uuid pk, brand_id fk, brand_company_id fk, rfq_event_id fk null,
  stage text check (13 brief stages), owner_id fk users,
  est_value numeric, est_gross_profit numeric, expected_close date,
  stakeholders jsonb, objections jsonb, competitors jsonb,
  meddpicc jsonb,                  -- brief §9 fields, nullable = unqualified
  next_action text, follow_up_at timestamptz,
  won_lost_reason text, created_at, updated_at
)
```

SQLite driver gets the same shape via `schema-sqlite.ts` extension.

---

## 4. Third-party providers — cost & limitation estimates

Estimates only (vendor pricing changes; verify before purchase). None are
required for Phase C schema work.

| Capability | Candidate | Est. cost | Limitations |
|---|---|---|---|
| Web search (signals, discovery) | Google Custom Search JSON API | free 100 queries/day; $5/1k after | 10 results/query; ToS limits caching; key required |
| News/tenders (signals) | GDELT (free), NewsAPI | GDELT free; NewsAPI dev free (100/day), prod ~$449/mo | NewsAPI dev forbids production use; tender portals often need per-portal scrapers (robots-aware) |
| Contact discovery | Hunter.io | free 25/mo; ~$49/mo starter | Domain-search only finds published emails; verification credits separate |
| Contact enrichment | Apollo.io | free tier ~50 credits/mo; paid from ~$49/user/mo | Coverage weaker in Africa; ToS restricts redistribution |
| Email verification | NeverBounce / ZeroBounce | ~$0.003–0.008/email | Bulk-oriented; false "accept-all" domains |
| AI qualification/drafting | Kimi (Moonshot) or DeepSeek API | DeepSeek ~$0.14/1M input, $0.28/1M output (cache-hit lower); Kimi comparable tier | Structured output needs validation; facts still require sources |
| Sending (Phase H, later) | Resend / SES | SES ~$0.10/1k emails | Warm-up, DKIM/SPF/DMARC, suppression handling required |

Current spend: $0 (Wikidata SPARQL discovery is free; no AI calls).

---

## 5. Security implications

1. **Service-role key stays server-only** — new tables must never be
   exposed through a client-side Supabase client; all access via the
   existing repo layer (same as today).
2. **RLS on every new table** — replicate the 0001 brand-membership
   policy pattern; extend the live RLS test suite to assert cross-brand
   denial on contacts, signals, rfq_events, opportunities (these hold
   the most sensitive data: named individuals, deal values).
3. **Contacts = personal data** — store only business-context data with a
   source URL and lawful-basis note; honor deletion by cascade from
   brand_companies; retention policy field deferred to Phase H.
4. **Webhook endpoint** — shared-secret header + idempotency key +
   payload size cap; raw payload stored verbatim for audit but access
   restricted to brand members.
5. **AI keys** — server env only, per-brand config optional; token usage
   logged to provider_usage for cost control.
6. **Signal fetching** — keep polite-fetch (robots.txt, timeouts, UA
   identification); no scraping of either own website's disallowed paths.

---

## 6. Implementation backlog (aligned to brief §18 phases)

| Phase | Scope | Depends on |
|---|---|---|
| A ✅ | SQLite→Supabase migration + audit | — |
| B ✅ (this doc) | RFQ inspection, gap analysis, architecture proposal | A |
| C | Migration 0002 (schema §3) + ICP segment admin UI + account profile research form + score decomposition (AD-2) + signals foundation (AD-4) + dual-driver tests | B |
| D | Contact discovery queue + verification adapter + committee view | C |
| E | Engagement plans + AI adapter (AD-3) + draft generation with evidence citations | C, D |
| F | rfq_events endpoint + manual entry + matching/dedupe + review queue (webhook hook on sites only with owner approval) | C |
| G | Opportunities pipeline + MEDDPICC + reminders + win/loss | F |
| H | Outreach automation: suppression, unsubscribe, rate limits, ramp-up — only after explicit owner approval | G, compliance build-out |
| I | Analytics expansion (contact/engagement/commercial dashboards) + retention | D–H |

Immediate next task: **Phase C — migration 0002** (icp_segments,
account_profiles, signals, contacts, qualification_scores) with RLS,
dual-driver implementation and tests.
