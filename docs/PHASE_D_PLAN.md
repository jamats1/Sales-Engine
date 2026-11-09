# Phase D Execution Plan — Contact Discovery, Enrichment & Intelligent Qualification

**Status:** Plan only. Implementation has NOT started and awaits explicit approval.
**Builds on:** Phase C (merged into `main` @ `1477e52`) — `contacts`, `signals`, `icp_segments`, `account_profiles`, `qualification_scores` tables and approval-queue UI already exist.

---

## Guiding invariants (carried from Phase C, non-negotiable)

1. **No fabricated data.** Every contact, email and signal must carry a real `source_id` with a traceable URL or API response reference.
2. **Human approval before use.** Contacts enter with `review_status = 'pending'`; emails enter with `email_status = 'found'` and may only become `verified` after a real verifier response. Both drivers already enforce this.
3. **Brand isolation.** All new queries go through the existing Repository interface with composite brand scoping; RLS tests extended, never weakened.
4. **Extend, don't duplicate.** Phase D plugs into the existing provider pattern (`server/providers/`), the existing AI adapter (`server/ai/` — none/kimi/deepseek), and the existing job pipeline (`server/jobs/pipeline.ts`). No parallel systems.
5. **No email sending.** Phase D discovers and verifies addresses only. Outreach automation is out of scope until separately authorized.

---

## 1. Hunter.io — email discovery & verification

**Role:** primary business-email finder and verifier.

- **Domain Search:** given a company domain (already stored on `companies`), return published email addresses with confidence scores and source URLs. Maps directly to `contacts.source_id` + `email_status = 'found'`.
- **Email Verifier:** separate endpoint returning deliverability status (valid / accept-all / invalid). Only a `valid` response may set `email_status = 'verified'`.
- **Pricing (verify before subscribing — figures are estimates as of writing):** free tier ~25 searches + 50 verifications/month; paid Starter ~$49/month (500 searches). Sufficient for a 100–300 account pilot on the free tier if batched carefully.
- **Limits:** rate-limited per second; requests must be queued through the existing polite-fetch/job runner with backoff.
- **Coverage:** strong for companies with corporate domains; weak for African SMEs that use Gmail/WhatsApp-only presence — those stay `email_status = 'unknown'`, which is an honest outcome, not a failure.

## 2. Apollo — contact discovery & enrichment

**Role:** decision-maker discovery (names, titles, seniority) where Hunter only finds addresses.

- People search by company domain + title keywords ("procurement", "import manager", "distributor owner", "head of sourcing").
- Returns name, title, LinkedIn URL (as *data*, not for scraping), sometimes email.
- **Pricing (estimate, verify):** free tier ~50 credits/month; Basic ~$49–59/user/month.
- **Coverage caveat:** Apollo's database is US/Europe-weighted. Expect thin results for West/East African SMEs; Huanda's international wholesale buyers (larger importers/distributors) should yield better. This asymmetry must be measured, not assumed — the pilot includes a per-brand hit-rate report.

## 3. Provider abstraction & fallback

Extend the existing provider pattern (already used for search providers) with a `ContactProvider` interface:

```
discoverContacts(company, opts) → ContactCandidate[]
verifyEmail(address) → VerificationResult
```

- Registry ordered by priority: Hunter → Apollo → (manual entry always available).
- **Fallback semantics:** a provider failure (rate limit, outage, zero results) falls through to the next provider and is logged as a `job_results` error entry with the provider name — silent swallowing is forbidden.
- Each provider adapter lives behind the interface so a paid provider can be swapped or removed without touching pipeline code.
- API keys live in `.env.local` only; new env vars go in `app/.env.example` with placeholder values.

## 4. LinkedIn identity discovery — permitted sources only

**Hard rule: no LinkedIn scraping** (ToS violation, account-ban risk, legal exposure). Instead:

- Use LinkedIn company/person URLs *returned by other providers* (Apollo, Hunter sources, Google CSE snippets) as identity evidence stored in `company_evidence` / contact metadata.
- Google Custom Search with `site:linkedin.com` queries is permitted and effective for finding public profile URLs and titles.
- Sales Navigator export workflows (manual CSV export by the user, imported via a documented CSV ingest) are a legitimate optional path — user-driven, not automated scraping.

## 5. Contact matching & deduplication

- **Primary dedupe (already in place):** `contacts.normalized_name` (generated column) + unique `(brand_id, company_id, normalized_name)`. Phase C's `normalizePersonName` handles case/whitespace.
- **Phase D additions:**
  - Email-level dedupe: normalized lowercase email unique per brand (new partial unique index `WHERE email IS NOT NULL`).
  - Cross-provider merge: same person from Hunter and Apollo merges into one contact row with multiple evidence rows, not two contacts.
  - Fuzzy guard: flag (don't auto-merge) same-company contacts with similar names (e.g. differing only by middle initial) for human decision in the approval queue.

## 6. Human approval workflow

Already scaffolded in Phase C (`/contacts` approval queue, `review_status` pending/approved/rejected, role-gated actions). Phase D completes it:

- Batch review UI: approve/reject with keyboard flow, filter by confidence, provider, company.
- Rejection reasons (enum + optional note) so the pipeline learns what to stop surfacing.
- Only `approved` contacts with `verified` emails are eligible for any future outreach phase — enforced at the query layer, not by convention.
- Audit: every approve/reject writes an `audit_events` row (existing mechanism).

## 7. Signal monitoring

Builds on Phase C `signals` table (12 categories, expiry, evidence-required).

- **Sources:** Google CSE news queries (free 100/day), GDELT (free, no key), company-website change detection via polite-fetch with ETag/Last-Modified caching.
- **Cadence:** a scheduled job per active brand, off-peak minute, respectful of free quotas. Africa-relevant signals (tenders, import policy, trade-fair participation) get dedicated query templates.
- **Dedupe:** existing unique `(brand_id, company_id, source_id, category)` prevents re-recording the same story; freshness handled by `expires_at` + status transitions.
- Signals feed `buying_intent` in qualification scoring — replacing today's stub with real observed events.

## 8. ICP-segment-aware scoring

Phase C stores six-dimension scores with `fit-1.1.0` mapping. Phase D makes segments active:

- `fitScore` gains an optional `icp_segment_id` override: when an account is assigned to a segment, segment-specific keyword/geo/size criteria replace the brand defaults; otherwise brand fallback applies (current behavior).
- Scoring weights configurable per brand (per Sprint-1 validation decision) — stored in brand settings, versioned (`scoring_version` column already exists).
- Rescore is idempotent and append-only: every re-run inserts a new `qualification_scores` row, preserving history for audit.

## 9. Buying-committee mapping

- Contacts grouped per account by role function: decision-maker / influencer / user / gatekeeper (derived from title classification rules, overridable by the user).
- Company detail page gains a "committee" section: coverage indicator (e.g. "decision-maker: missing") drives next-best-action hints.
- Coverage gaps feed back into discovery jobs as targeted queries (e.g. search for procurement titles at accounts lacking a decision-maker).

## 10. Provider pricing, limits & geographic coverage — evaluation matrix

| Provider | Free tier | Paid entry | Key limits | Africa coverage | Huanda (intl) coverage |
|---|---|---|---|---|---|
| Hunter.io | ~25 searches/mo | ~$49/mo | rate limits; domain-dependent | Weak for SME Gmail-only firms | Good |
| Apollo | ~50 credits/mo | ~$49–59/user/mo | credit-based | Thin (US/EU-weighted) | Good |
| Google CSE | 100 queries/day | $5/1000 queries | 10 results/query | Good (index-dependent) | Good |
| GDELT | Free | — | rate limits | Moderate | Good |

**Evaluation protocol before any paid subscription:**
1. Run each provider's free tier against a 20-account sample (10 Soley Africa, 10 Huanda international).
2. Measure: hit rate (contacts found/account), verification rate, relevance (human-approved %), cost per approved contact.
3. Produce a written comparison; only then recommend a paid plan. Estimated pilot cost: **$0** (free tiers) for the sample; ~$49–98/month if both Hunter and Apollo prove out.

---

## Delivery sequence (once approved)

1. **D1:** `ContactProvider` interface + Hunter adapter (domain search + verify), `.env.example` updates, unit tests with recorded fixtures.
2. **D2:** Discovery pipeline wiring + approval-queue batch UI + rejection reasons + email dedupe migration (0003).
3. **D3:** Apollo adapter + cross-provider merge + per-brand hit-rate report.
4. **D4:** Signal monitors (Google CSE news, GDELT, site-change) + buying-intent scoring hook.
5. **D5:** Segment-aware scoring + committee mapping UI.
6. **D6:** Provider evaluation report + paid-plan recommendation.

Each step: tests first (unit → SQLite integration → live Supabase RLS → browser), docs updated, feature branch → develop → main. No step ships with skipped live tests.

## Explicitly out of scope for Phase D

- Email sending / sequences / SMTP or provider-based outreach.
- LinkedIn scraping or automation of any kind.
- Changing `DATABASE_DRIVER` in any environment without explicit authorization.
