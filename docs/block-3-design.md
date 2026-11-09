# Sales Engine — Block 3 Design: Global B2B Demand & Supplier Intelligence

Date: 2026-11-10 · Branch: `feature/phase-f-supplier-registration` · Status: **design for review — no implementation code**

> This document supersedes the earlier assumption that Sales Engine primarily
> helps Soley B2B and Huanda Shop register for and directly win government
> tenders. The commercial model is **sourcing and supply partnership**: we
> serve the contractors, distributors and procurement organisations that
> already have purchasing requirements — including companies that have won
> government contracts. Phase F supplier registration remains one of four
> intelligence modules, not the core product.

---

## 1. Existing architecture reuse analysis

Inventory of what exists today (verified against migrations 0001–0007 and the
repository drivers). The rule for Block 3: **extend, don't rebuild**.

| Existing asset | What it already does | Block 3 disposition |
|---|---|---|
| `companies` (global, deduped by `normalized_domain` / `canonical_name`) | 167 researched companies with country, industry, buyer_type | **Reuse as the single company registry** — buyers, contractors AND manufacturers. Add roles via a new table, never duplicate company rows. |
| `brand_companies` | Per-brand evaluation: status (new/needs_review/approved/rejected), fit_score, confidence, explanation | **Reuse** — per-brand view of each buyer/manufacturer. |
| `contacts` | Brand-scoped, composite FK to `brand_companies`, email_status lifecycle, review approval workflow, dedupe by normalized name, domain attribution (Phase D) | **Reuse unchanged** — decision-maker discovery rides the existing approval workflow. |
| `sources` + `company_evidence` | Traceable evidence for every claim | **Reuse** — every award, demand classification and manufacturer fact must carry these. |
| `tenders` + `tender_brand_relevance` + `tender_events` + `tender_documents` (Phase E) | Live discovery from eTenders ZA + PPIP KE, per-brand relevance with preserved human decisions, lifecycle history, idempotent reruns | **Extend** — add award capture (new `contract_awards` table) and award-triggered buyer research. Tender discovery itself unchanged. |
| `icp_segments`, `account_profiles`, `signals`, `qualification_scores` (Phase C) | ICP definitions, account research, GDELT signal monitoring, six-dimension qualification history | **Reuse** — signals + qualification feed buyer credibility scoring. |
| `provider_settings`, `provider_attempts`, `budget_settings`, `provider_usage` (Phase D) | Free-first provider registry, per-call cost tracking, retries, $0-budget operation | **Reuse** — every new source registers here; no provider runs outside this accounting. |
| `discovery_jobs` + `job_results` | Batch discovery runs with audit | **Reuse** — award-triggered research becomes new job types. |
| `audit_events` | Append-only audit | **Reuse** for all pipeline mutations. |
| `supplier_registration_*` (Phase F, 7 tables) | Worldwide registration opportunities, requirements, per-brand relevance (decisions preserved), document library (RESTRICT-protected), applications, coverage, events | **Retain unchanged**; Module C expands its *usage* (corporate programmes) via a small additive change (§6). |
| Country registry + eligibility engine + brand profiles (Phase F Block 2) | Worldwide ISO-3166 coverage, deterministic eligibility with verified-evidence gate | **Reuse** — regulatory-feasibility scoring consumes the eligibility engine. |
| Dual-driver (Supabase/SQLite) + RLS | Brand isolation, live-tested | **Mandatory for every new table** — same policy patterns. |

**What remains unchanged:** Phase E tender discovery + relevance, Phase D
contact attribution and approval workflow, Phase F Block 1/2 (schema,
registry, eligibility engine), all RLS policies, the $0 free-first provider
architecture, the no-email-sending restriction.

---

## 2. Revised commercial intelligence architecture

Four modules over the shared foundation:

```
                        ┌────────────────────────────────────┐
                        │  sources · company_evidence ·       │
                        │  provider_settings/attempts ·       │
                        │  audit_events  (shared foundation)  │
                        └────────────────────────────────────┘
   ┌──────────────────┐  ┌──────────────────┐  ┌──────────────────┐  ┌──────────────────┐
   │ A. Tender & Award │  │ B. Buyer &        │  │ C. Vendor        │  │ D. Supply &      │
   │    Intelligence   │  │    Contractor     │  │    Registration  │  │    Manufacturer  │
   │                   │  │    Intelligence   │  │    Intelligence  │  │    Intelligence  │
   │ tenders (exist.)  │  │ companies (exist.)│  │ supplier_regis- │  │ companies (role= │
   │ contract_awards   │  │ company_roles     │  │ tration_* (ex.) │  │ manufacturer)    │
   │ (NEW)             │  │ (NEW)             │  │ + corporate     │  │ product_require- │
   │                   │  │ contacts (exist.) │  │   programmes    │  │ ments (NEW)      │
   │                   │  │                   │  │                 │  │ supplier_matches │
   │                   │  │                   │  │                 │  │ (NEW)            │
   └────────┬─────────┘  └────────┬─────────┘  └────────┬────────┘  └────────┬─────────┘
            └──────────────┬──────┴─────────────────────┴────────────────────┘
                           ▼
              ┌─────────────────────────────┐
              │  COMMERCIAL OPPORTUNITY      │
              │  PIPELINE (NEW)              │
              │  commercial_opportunities    │
              │  opportunity_events          │
              │  rfqs · quotations           │
              └─────────────────────────────┘
```

The connecting chain (per §6 of the directive):

`tenders` → `contract_awards` → `companies` (winner) → `product_requirements`
→ `contacts` → `rfqs` → `companies` (manufacturer) → `quotations` → purchase
order (stage on the opportunity, documents manual).

---

## 3. Tender-to-award-to-buyer workflow

```
 tender published ──► tender_brand_relevance (existing, decisions preserved)
        │
        ▼  status transition observed by discovery rerun (tender_events)
 tender closed/awarded
        │
        ▼  award notice found (same portal, award feeds, manual entry)
 contract_awards row  ── winner name ──► resolve/create companies row
        │                                  (dedupe: normalized_domain →
        │                                   canonical_name → create)
        ▼
 discovery_job type "award_buyer_research"  ──► website, activities, projects,
        │                                       product requirements, evidence
        ▼
 product_requirements rows (what the winner must now deliver)
        ▼
 brand relevance match (both brands, independently — existing profiles)
        ▼
 commercial_opportunities row (stage: discovered) per relevant brand
        ▼
 contact enrichment (existing Phase D workflow, approval-gated)
```

Key rules:
- **Tender discovery continues after the award** — closing a tender is a
  trigger, not an end. Award status is a watched field on `tenders`; the
  transition logs a `tender_events` row (existing mechanism).
- **An award always names its evidence** (`source_id` + URL); an award
  without a published winner records the winner as unresolved — never guessed.
- **Award → research is a job, not a blocker** — discovery runs stay fast;
  research is queued via `discovery_jobs` with the existing throttling.

---

## 4. Buyer discovery strategy

Sources, in priority order (all free-first, registered in `provider_settings`):

1. **Award notices on portals we already poll** — eTenders ZA publishes award
   results; PPIP KE publishes award statuses. Adapter extension, not new
   providers.
2. **Multilateral award databases** — UNGM award notices, World Bank
   procurement awards, AfDB contract awards (public pages; robots-compliant
   checks, manual/CSV fallback where terms are unclear).
3. **Corporate procurement portals** — mining houses, hospital groups,
   construction contractors publish supplier onboarding pages; discovered
   through targeted search + manual curation, recorded as
   `supplier_registration_opportunities` (Module C).
4. **Public directories + company websites** — existing discovery
   infrastructure (`discovery_jobs`, team-page extraction).
5. **CSV imports and manual research** — first-class input path at $0 budget.

Every buyer lands in `companies` once (global dedupe), gets per-brand
evaluation in `brand_companies`, and role tags in the new `company_roles`
table with evidence: `prime_contractor`, `tender_winner`,
`project_developer`, `distributor`, `importer`, `wholesaler`,
`corporate_procurement`, `institutional_purchasing`, `manufacturer`.

Decision-makers vs generic contacts: the existing contact pipeline already
distinguishes named professionals from role inboxes (Phase D attribution +
contact categories). Block 3 adds a `buyer_authority` classification on
contacts (decision_maker | influencer | gatekeeper | generic) driven by
published job titles only — never inferred beyond evidence.

---

## 5. Contact enrichment strategy

Unchanged mechanics, extended purpose:

- **Provider order**: team-page extraction (free) → pattern generation
  (unverified) → optional paid verification (Hunter/Apollo) only when
  explicitly enabled and budgeted. Costed through `provider_attempts`.
- **Approval-gated**: `review_status` stays human-controlled; no outreach at
  any pipeline stage without `contact_approved`.
- **Evidence**: every contact keeps `source_id`; generated emails stay
  `email_status = found` (never `verified`) until actually verified.
- **New for Block 3**: contacts link into opportunities
  (`commercial_opportunities.primary_contact_id`) so the pipeline knows who
  the conversation is with — the contact record itself is untouched.

---

## 6. Corporate vendor registration strategy

Phase F architecture is retained **unchanged**. The only additive change:
registration programmes are not only government — they include corporate
buyer programmes (mining vendor portals, hospital supplier registration,
contractor onboarding, distributor applications, NGO supplier databases).

Additive schema change (one migration, both drivers):

- `supplier_registration_opportunities.jurisdiction` CHECK gains
  **`'corporate'`** (the enum already covers national…institutional;
  corporate programmes need one new value, plus existing 'soe' already
  covers state-owned enterprises).
- The eligibility engine treats `'corporate'` like `'institutional'` for
  jurisdiction purposes (no government-specific assumptions).

Everything else — per-brand relevance with preserved decisions, document
library, coverage, RESTRICT delete semantics, events — carries over as-is.
Corporate programmes are discovered by the Module B research jobs and by
manual/CSV entry, and flow through the same assessment service.

---

## 7. Product and manufacturer matching architecture

**Product categories** are configuration, not code — new table
`product_categories` (slug, label, brand relevance mapping, keyword sets).
Initial 12 categories per directive: industrial machinery, construction
materials, agricultural machinery & inputs, solar & electrical, automotive
parts & tyres, pharmaceuticals & healthcare products, medical consumables,
furniture & homeware, electronics, office equipment, hospitality supplies,
general wholesale commodities. Pharmaceuticals remain ordinary categories —
destination-country compliance is a scoring/regulatory check, not a separate
business module.

**Demand side** — `product_requirements`: what a buyer needs (category,
description, specifications, quantity, target price, target date, demand
classification, source evidence). Linked to the buyer company and, when
applicable, to the award that generated it.

**Supply side** — manufacturers are `companies` rows with role
`manufacturer` (primarily China, but worldwide). Capability facts (factory
identity, certifications, capacity, MOQ, lead time, packaging, shipping
options) live in `manufacturer_capabilities` (company_id, category,
attributes jsonb, evidence source_id). Primarily a China-sourcing database
at first: seeded by manual research and CSV, not scraped at scale.

**Matching** — `supplier_matches` (requirement_id, manufacturer_company_id,
match_score, match_explanation jsonb, price/spec/quality/shipping comparison
fields, status). Matching is **multi-factor by design**: quality,
compliance, reliability and delivery are first-class comparison fields;
`match_explanation` must state why — the cheapest option never wins by
default. Estimated landed cost is a nullable computed field with its
assumptions recorded; no invented prices.

---

## 8. Commercial opportunity data model

New migration `0008_commercial_pipeline` (both drivers, full RLS). Five new
tables; every human-decision field follows the preserved-on-upsert pattern.

```
contract_awards (NEW — shared intelligence)
  id, tender_id → tenders (null when award found without captured tender),
  winner_company_id → companies (null = winner unresolved),
  winner_name_raw text (as published),
  award_value numeric null, currency text null,        -- null unless published
  contract_duration text null, awarded_scope text null,
  product_summary text null,
  institution text, country_code char(2),
  source_id → sources not null, awarded_at date null,
  unique(tender_id, winner_company_id), unique(source_id) -- one award per notice

company_roles (NEW — shared)
  company_id → companies, role text check (...9 roles...),
  source_id → sources not null,            -- why we believe this role
  unique(company_id, role, source_id)

product_categories (NEW — shared config)
  slug pk, label, brand_relevance jsonb,   -- {soley-b2b: [keywords], huanda-shop: [keywords]}
  active boolean

product_requirements (NEW — shared)
  id, buyer_company_id → companies, award_id → contract_awards null,
  category_slug → product_categories, description text,
  specifications jsonb, quantity numeric null, unit text null,
  target_price numeric null, currency text null,
  target_delivery_date date null,
  demand_class text check ('confirmed','publicly_announced','inferred','potential'),
  source_id → sources not null,            -- demand evidence, always
  created/updated

manufacturer_capabilities (NEW — shared)
  company_id → companies, category_slug → product_categories,
  attributes jsonb,                        -- factory, certs, capacity, MOQ, lead time…
  source_id → sources not null,
  unique(company_id, category_slug, source_id)

commercial_opportunities (NEW — brand-scoped, RLS is_brand_member)
  id, brand_id → brands,
  buyer_company_id → companies,
  requirement_id → product_requirements null,
  award_id → contract_awards null,
  registration_opportunity_id → supplier_registration_opportunities null,
  primary_contact_id → contacts null,
  stage text check ('discovered','researching','qualified','contact_identified',
    'contact_approved','outreach_ready','rfq_received','sourcing',
    'supplier_matched','quotation_submitted','negotiation','purchase_order',
    'won','lost'),
  demand_class text check (…) not null default 'potential',
  estimated_value numeric null, currency text null,     -- null unless evidenced
  estimated_quantity numeric null,
  target_delivery_date date null,
  commercial_fit numeric null,                          -- 0–100, explainable
  confidence numeric null,                              -- 0–1, SEPARATE from fit
  score_explanation jsonb,
  next_action text, owner_user_id → profiles null,
  human_decision_at timestamptz null,                   -- stage transitions are human
  unique(brand_id, requirement_id)                      -- one pipeline per brand per need

opportunity_events (NEW — brand-scoped)
  opportunity_id, brand_id, field, old_value, new_value, created_at
  -- stage changes, score changes, owner changes: full audit history

rfqs (NEW — brand-scoped)
  id, opportunity_id, brand_id, received_at, reference text null,
  specifications jsonb, quantities jsonb, target_price numeric null,
  response_deadline timestamptz null, source_id → sources null, status text

quotations (NEW — brand-scoped)
  id, opportunity_id, rfq_id null, brand_id,
  items jsonb, total_amount numeric null, currency text null,
  status text check ('draft','submitted','under_negotiation','accepted','rejected','expired'),
  submitted_at timestamptz null, notes text

supplier_matches (NEW — shared computation, brand-scoped decisions)
  requirement_id, manufacturer_company_id, brand_id,
  match_score numeric, match_explanation jsonb,
  price_position text null, quality_notes text null,
  compliance_notes text null, delivery_notes text null,
  status text default 'new'                -- human decision, preserved
```

**Demand classification is a hard separation** (per directive §4):
`confirmed` (buyer told us / we hold an RFQ) > `publicly_announced`
(tender/award published) > `inferred` (signals suggest need) > `potential`
(research lead). The classification is set by evidence, never by score.

RLS: shared tables (awards, roles, requirements, capabilities, categories)
follow the tender pattern — member read, service-role write. Brand tables
(opportunities, events, rfqs, quotations, matches) follow `is_brand_member`
with preserved human decisions. SQLite mirror with identical semantics.

---

## 9. Commercial scoring model

`commercial_fit` (0–100) = weighted sum of eleven components, each scored
0–1 with a recorded rationale in `score_explanation`:

| Component | Weight (default) | Evidence source |
|---|---|---|
| Demand evidence | 15 | demand_class: confirmed 1.0, publicly_announced 0.75, inferred 0.35, potential 0.15 |
| Buyer credibility | 10 | account_profiles, qualification_scores, track record |
| Buyer purchasing authority | 8 | contact buyer_authority classification |
| Product match | 12 | category keyword match vs brand profile |
| Quantity & commercial value | 8 | published values only; null → neutral 0.3, never invented |
| Buyer accessibility | 8 | verified contact channels available |
| Supplier availability | 10 | manufacturer_matches exist for the requirement |
| Regulatory feasibility | 10 | Phase F eligibility engine verdict |
| Shipping feasibility | 7 | route/mode evidence from manufacturer capabilities |
| Expected gross margin | 7 | evidenced price points; null → neutral |
| Time sensitivity | 5 | closing/delivery dates vs lead times |

Weights live in brand `scoring_config` (existing pattern — configurable per
brand, not hard-coded).

**Hard rules:**
- `confidence` (0–1) is computed separately from evidence completeness and
  freshness — it is never merged into fit. A high-fit, low-confidence
  opportunity is shown as exactly that.
- **Fit can never upgrade demand class.** An inferred-demand opportunity
  with fit 95 is still `inferred`. Demand class changes only with new
  evidence (and logs an `opportunity_events` row).
- Inferred demand caps commercial_fit at 60; potential at 40 — so the
  ranking itself respects evidence quality.

---

## 10. Global source/provider matrix

| Source | Coverage | Data | Method | Cost |
|---|---|---|---|---|
| eTenders ZA (existing) | ZA national/provincial | tenders + award results | public JSON API | free |
| PPIP KE (existing) | Kenya | tenders + award status | public JSON API | free |
| UNGM | global/multilateral | notices, awards, vendor registration | public pages/API | free |
| TED (EU) | EU + institutions | notices, award notices (CA section) | public search/API | free |
| SAM.gov | US federal | opportunities, awards, entity registration | public API (key, free) | free |
| World Bank procurement | global projects | notices + contract awards | public pages | free |
| AfDB | Africa projects | notices + awards | public pages (403 to bots — manual/assisted) | free |
| PRAZ ZW, GHANEPS GH, PPRA TZ/BW, CPB NA, ZPPA ZM | national Africa | registration + awards | portal checks, manual/CSV | free |
| Corporate/mining portals (e.g. major mining houses' vendor pages) | Africa/global corporates | supplier onboarding, procurement contacts | robots-compliant page checks + manual | free |
| GDELT (existing) | global news | expansion/demand signals | free API (rate-limited, unreliable on shared IPs) | free |
| Company websites (existing) | global | teams, projects, supplier pages | permitted extraction | free |
| Public directories | global | company identity | manual/CSV | free |

## 11. Free vs paid providers

**Free-first is permanent.** At $0 the system runs on: official public
sources, permitted website research, CSV imports, manual research, and the
existing free providers. New in Block 3 at $0: award capture, buyer
research, opportunity pipeline, manufacturer matching — all deterministic.

**Paid stays optional** (previously evaluated, not enabled):
Hunter.io / Apollo.io (contact discovery & verification) — evaluated in the
Phase D provider analysis; pricing and limits **NEEDS VERIFICATION** before
any commitment. Any paid provider plugs into `provider_settings` with
cost-per-call and budget caps; none is required for any Block 3 capability.

---

## 12. Testing and acceptance criteria

Per stage (§13), each must pass before the next begins:

1. **Schema parity**: migration applies on Supabase + SQLite; identical
   CHECK semantics (demand_class enums, pipeline stages); RLS live tests
   with real JWTs (anon sees nothing, cross-brand isolation, shared-table
   write blocks).
2. **Award workflow**: tender → award → company resolution (dedupe: no
   duplicate company for an existing domain); award without winner stays
   unresolved; award events logged; idempotent reruns.
3. **Pipeline integrity**: stage transitions are human (human_decision_at
   set, event logged); one opportunity per brand per requirement; demand
   class never upgrades via scoring; fit caps for inferred/potential
   enforced in tests.
4. **Scoring**: unit tests per component + cap rules + confidence/fit
   separation; weights configurable per brand; null values never become
   invented numbers.
5. **Matching**: multi-factor explanations present; cheapest-never-wins rule
   (a lower-priced, lower-quality match must not auto-rank first without
   explanation); evidence required for capability facts.
6. **Regression**: full local suite, all live Supabase suites, TypeScript,
   production build, browser smoke tests.
7. **Cost**: `getMonthlySpendCents()` = $0 after every test run.

## 13. Implementation stages

| Stage | Scope | Depends on |
|---|---|---|
| **3a — Awards & buyer intelligence** | migration 0008 (awards, roles, categories, requirements), award adapters on existing tender providers, award→research job, company resolution + dedupe, tests | accepted design |
| **3b — Opportunity pipeline & scoring** | opportunities + events + rfqs + quotations tables, pipeline service (stage transitions human-gated), commercial scoring engine, tests | 3a |
| **3c — Vendor registration expansion** | 'corporate' jurisdiction, corporate programme discovery feeding Phase F assessment, tests | parallel with 3b |
| **3d — Manufacturer & matching** | manufacturer_capabilities, supplier_matches, matching engine with multi-factor explanations, China-first manual/CSV seeding path, tests | 3b |
| **3e — Dashboard surfaces** | pipeline board, award feed, buyer research views, matching views (browser-tested) | 3b–3d |

Each stage: feature-branch commit, full regression, report, **STOP for
acceptance** — same discipline as Blocks 1–2.

## 14. Risks and limitations

- **Award data availability**: not all portals publish winners or values.
  Unresolved winners stay unresolved; coverage varies by country and will be
  reported honestly per portal.
- **AfDB and some corporate portals block automated access** (403 observed)
  — manual/assisted entry paths required; no circumvention.
- **Manufacturer intelligence starts thin** — China-first seeding is manual
  research + CSV; there is no free large-scale manufacturer API. Matching
  quality grows with curated data.
- **Demand inference is conservative by design** — inferred/potential caps
  mean genuine opportunities may rank lower until evidence arrives; this is
  intentional (never fabricate purchasing intent).
- **GDELT reliability** on shared IPs remains a known limitation for signal
  monitoring.
- **Values and quantities** are null unless published — the pipeline will
  contain opportunities without value estimates; scoring treats nulls as
  neutral, never as zero or invented figures.
- **No email sending** at any stage without explicit authorization; the
  pipeline stops at `outreach_ready`.
```

---

*End of design. Awaiting review; no implementation code has been written for
Block 3.*
