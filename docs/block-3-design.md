# Sales Engine — Block 3 Design (v2): Global B2B Demand & Supplier Intelligence

Date: 2026-11-10 · Branch: `feature/phase-f-supplier-registration` · Status: **design v2 for review — no implementation code**

> v2 incorporates the design review corrections of 2026-11-10: full migration
> inventory with stage dependencies, multi-winner/multi-lot award identity,
> composite-FK brand isolation, buyer-authority evidence model, commercial
> demand integrity (contract value ≠ our revenue), and two opportunity
> acquisition routes over one pipeline.
>
> Strategic direction (unchanged from v1): Soley B2B and Huanda Shop operate
> as **sourcing and supply partners behind the contractors** — serving
> organisations that already have purchasing requirements, including but not
> limited to government contract winners. Phase F supplier registration is
> one of four intelligence modules, not the core product.

---

## 1. Existing architecture reuse analysis

Verified against migrations 0001–0007 and both repository drivers.
Rule: **extend, don't rebuild**.

| Existing asset | What it already does | Block 3 disposition |
|---|---|---|
| `companies` (global, deduped by `normalized_domain` / `canonical_name`) | 167 researched companies | **Single company registry** — buyers, contractors AND manufacturers. Roles via a new table; company rows are never duplicated. |
| `brand_companies` | Per-brand evaluation (status, fit_score, confidence) | **Reuse** for per-brand view of every company. |
| `contacts` | Brand-scoped, composite FK `(brand_id, company_id)` → `brand_companies`, email lifecycle, approval workflow, domain attribution | **Reuse + additive columns** for buyer authority (§5). No structural change to existing behaviour. |
| `sources` + `company_evidence` | Traceable evidence | **Mandatory** for every award, role, demand and capability fact. |
| `tenders` + `tender_brand_relevance` + `tender_events` + `tender_documents` | Live discovery, per-brand relevance with preserved decisions, lifecycle history | **Extend** — award capture links here; discovery itself unchanged. |
| `icp_segments`, `account_profiles`, `signals`, `qualification_scores` | ICP, account research, signals, six-dimension qualification | **Reuse** — feeds buyer credibility scoring. |
| `provider_settings`, `provider_attempts`, `budget_settings`, `provider_usage` | Free-first provider accounting | **Reuse** — every new source registers; nothing runs outside cost tracking. |
| `discovery_jobs` + `job_results`, `audit_events` | Batch jobs, audit | **Reuse** — award-triggered research is a new job type. |
| `supplier_registration_*` (Phase F, 7 tables) | Worldwide registration opportunities, preserved decisions, RESTRICT-protected document links | **Retain**; one additive jurisdiction value (§7). |
| Country registry, eligibility engine, brand profiles (Block 2) | Deterministic eligibility with verified-evidence gate | **Reuse** — regulatory-feasibility scoring input. |
| Dual-driver + RLS | Brand isolation, live-tested | **Mandatory** for every new table. |

**Unchanged:** Phase E tender discovery/relevance, Phase D contact
attribution + approval workflow, Phase F Block 1/2, all existing RLS
policies, $0 free-first operation, no-email restriction.

---

## 2. Revised commercial intelligence architecture

Four modules over the shared foundation, converging on one pipeline:

```
   ┌──────────────────┐  ┌──────────────────┐  ┌──────────────────┐  ┌──────────────────┐
   │ A. Tender & Award │  │ B. Buyer &        │  │ C. Vendor        │  │ D. Supply &      │
   │    Intelligence   │  │    Contractor     │  │    Registration  │  │    Manufacturer  │
   │ tenders (exist.)  │  │    Intelligence   │  │    Intelligence  │  │    Intelligence  │
   │ contract_awards   │  │ companies (exist.)│  │ supplier_regis- │  │ companies (role= │
   │ award_lots (NEW)  │  │ company_roles     │  │ tration_* (ex.) │  │ manufacturer)    │
   │                   │  │ (NEW)             │  │ + 'corporate'   │  │ manufacturer_    │
   │                   │  │ contacts + buyer  │  │   jurisdiction  │  │ capabilities(NEW)│
   │                   │  │   authority (NEW  │  │                 │  │ supplier_matches │
   │                   │  │   columns)        │  │                 │  │ (NEW)            │
   └────────┬─────────┘  └────────┬─────────┘  └────────┬────────┘  └────────┬─────────┘
            └──────────────┬──────┴─────────────────────┴────────────────────┘
                           ▼
              ┌─────────────────────────────┐
              │  COMMERCIAL OPPORTUNITY      │
              │  PIPELINE                    │
              │  product_requirements (NEW)  │
              │  commercial_opportunities    │
              │  opportunity_events          │
              │  rfqs · quotations (NEW)     │
              └─────────────────────────────┘
              over: sources · evidence · provider accounting · audit (existing)
```

---

## 3. Award identity and deduplication (review correction 2)

An award notice is **not** identified by `source_id`. Notices are messy:
multiple winners per tender, multiple lots per notice, multiple notices per
tender, winners sometimes unpublished. The model separates *notice* from
*lot*:

```
contract_awards  (the NOTICE — one row per published award notice)
  id, portal, portal_award_id null,      -- portal's own award/notice id
  notice_ref text null,                  -- official award reference number
  tender_id → tenders null,              -- null when award found without captured tender
  title text, institution text, country_code char(2),
  total_value numeric null, currency text null,   -- published totals only
  published_at date null,
  source_id → sources not null,          -- evidence, NOT the identity
  raw jsonb, first_seen_at, last_seen_at

award_lots  (the AWARDED WORK — one row per lot/winner)
  id, award_id → contract_awards on delete cascade,
  lot_number text null,                  -- null = single-lot award
  title text null, scope text null,
  winner_company_id → companies null,    -- null = winner UNRESOLVED
  winner_name_raw text,                  -- exactly as published
  lot_value numeric null, currency text null,
  contract_duration text null,
  awarded_at date null,
  source_id → sources null               -- when the lot has its own notice
```

**Stable portal-specific award identity** (tiered, deterministic):

| Tier | Condition | Identity (unique index) |
|---|---|---|
| 1 | Portal assigns an award/notice id | `unique(portal, portal_award_id)` |
| 2 | Official reference number published | `unique(portal, btrim(notice_ref), btrim(institution)) where notice_ref is not null` (same NULL-safe pattern as `tenders_ref_org_uniq`) |
| 3 | Neither id nor ref | Fallback key: `unique(portal, coalesce(tender_id::text,''), md5(lower(btrim(title)) || '|' || coalesce(published_at::text,'')))` — deterministic for identical re-ingestion, collision-resistant across distinct notices |

Lot identity: `unique(award_id, coalesce(lot_number,''), lower(btrim(winner_name_raw)))`.

Guarantees:
- **Multiple winners per tender** → multiple `award_lots` under one or more notices.
- **Multiple lots per award** → lot rows under one notice.
- **Multiple award notices per tender** → multiple `contract_awards` rows (distinct identities; all link the same `tender_id`).
- **Unresolved winners** → `winner_company_id` null; `winner_name_raw` preserved; resolution is a separate, auditable step (§4 workflow).
- **Repeat ingestion** → upsert on tier identity + lot identity; zero duplicates (regression-tested with triple reruns).
- `source_id` is evidence and provenance — never the dedupe key.

---

## 4. Tender-to-award-to-buyer workflow

```
 tender published ──► tender_brand_relevance (existing, decisions preserved)
        │  status transition (existing tender_events watcher)
        ▼
 tender closed ──► award notice(s) ingested ──► contract_awards + award_lots
        │                                          (tiered identity upsert)
        ▼
 winner resolution (per lot): normalized_domain match ──► canonical_name
        match ──► create companies row ──► still unresolved? stays null
        │
        ▼  discovery_job type "award_buyer_research" (existing job infra)
 buyer research: website, activities, projects, product needs, evidence
        ▼
 product_requirements rows (contract-driven demand, route A)
        ▼
 brand relevance (both brands, independent — existing profiles)
        ▼
 commercial_opportunities (stage: discovered) per relevant brand
        ▼
 contact enrichment (existing Phase D approval-gated workflow)
```

Rules:
- Award status is a watched field on `tenders`; transitions log
  `tender_events` (existing mechanism).
- Every award/lot names its evidence (`source_id`); winners are never
  guessed — unresolved stays unresolved.
- Award → research is a queued job with existing throttling, never inline.

---

## 5. Buyer authority evidence model (review correction 4)

Additive columns on `contacts` (no behaviour change to existing rows; all
nullable, default null):

```
contacts + buyer-authority columns
  published_title text null,           -- job title exactly as published
  authority_class text null check (authority_class in
    ('decision_maker','influencer','gatekeeper','generic')),
  authority_confidence text null check (authority_confidence in ('low','medium','high')),
  authority_source_id → sources null,  -- the evidence for the classification
  authority_classified_at timestamptz null,
  authority_verified_at timestamptz null  -- human verification timestamp
```

Classification rules (deterministic, evidence-bound):

| Class | Assigned when | Never when |
|---|---|---|
| `decision_maker` | Published title shows purchasing authority (e.g. "Procurement Manager", "Head of Supply Chain", "Buyer") from a traceable source | From a generic inbox, a guess, or an unverified profile |
| `influencer` | Published technical/operational title (engineer, project manager) | — |
| `gatekeeper` | Published administrative/coordination title | — |
| `generic` | Role inbox (info@, sales@, procurement@) or unnamed contact | — and a generic contact can **never** be re-classified upward without a named, titled, sourced person |

- `authority_class` is null until evidence exists; classification writes
  `authority_source_id` + `authority_classified_at`; a human confirming the
  classification sets `authority_verified_at`.
- **Never infer purchasing authority from a generic inbox** — enforced in
  the classifier and covered by regression tests (generic inputs must yield
  `generic` or null, regardless of other signals).

---

## 6. Commercial demand integrity (review correction 5)

Six concepts, six distinct storage locations — never conflated:

| Concept | Storage | Rule |
|---|---|---|
| **Contract value** | `contract_awards.total_value` / `award_lots.lot_value` | The winner's contract with the institution. **Never** copied into any Soley/Huanda revenue field. |
| **Contract scope** | `award_lots.scope`, `contract_awards.title` | Descriptive text as published. |
| **Product requirement** | `product_requirements` (specs, quantity, target price) | What the buyer needs to source; derived demand with its own evidence. |
| **Publicly announced demand** | `product_requirements.demand_class = 'publicly_announced'` | Tender/award/announcement published by the buyer. |
| **Confirmed purchasing demand** | `demand_class = 'confirmed'` | Requires an actual RFQ row or a direct buyer statement with source — nothing else qualifies. |
| **Actual RFQ** | `rfqs` table (received_at, reference, specifications, deadline) | A real document/event in the pipeline, not a demand hint. |

`commercial_opportunities.estimated_value` is **our** potential sales value
and may only be set with a recorded basis: `value_basis text check
('rfq','quotation','published_price','manual_estimate')` — null value with
null basis is the honest default. A database-enforceable rule: triggers are
overkill, but the pipeline service asserts `estimated_value is null or
value_basis is not null`, regression-tested on both drivers; and no code
path reads `award_lots.lot_value` into opportunity value (guard test:
pipeline creation from an award leaves `estimated_value` null).

Demand classes stay: `confirmed` > `publicly_announced` > `inferred` >
`potential`. Classification changes only with new evidence, logging an
`opportunity_events` row.

---

## 7. Two acquisition routes, one pipeline (review correction 6)

`commercial_opportunities.origin text not null check (origin in
('contract_driven','independent_demand','vendor_registration','manual'))`.

**Route A — contract-driven demand**: tender → award → winner → requirement
→ opportunity (`award_id` set). Covered by §4.

**Route B — independent purchasing demand**: distributors, importers,
wholesalers, hospitals, corporate procurement teams discovered via Module B
research, directories, corporate portals, CSV and manual entry. Their
`product_requirements` rows have `award_id = null`, `origin =
'independent_demand'`, and their own evidence (published procurement pages,
supplier-onboarding announcements, direct statements).

Both routes produce the **same** pipeline row shape, the same scoring, the
same human-gated stages. Route is metadata for analysis, not a fork in the
workflow. `vendor_registration` origin links Phase F assessments that
convert into pursued registrations; `manual` covers human-entered leads.

---

## 8. Commercial opportunity data model & migration inventory (review correction 1)

**Correction to v1: the proposal is ELEVEN new tables across three
migrations, plus one table alteration and one CHECK extension — not "five
tables".** Complete inventory:

| Migration | Stage | Contents | Depends on |
|---|---|---|---|
| `0008_award_intelligence` | **3a** | `contract_awards`, `award_lots`, `company_roles`, `product_categories`, `product_requirements` (5 tables) + `contacts` buyer-authority columns (§5) + `unique(id, brand_id)` on `contacts` (for composite FK target) | Phase E tenders, companies, sources |
| `0009_commercial_pipeline` | **3b** | `commercial_opportunities`, `opportunity_events`, `rfqs`, `quotations` (4 tables) | 0008 (requirements, contacts unique key) |
| `0010_corporate_registration` | **3c** | `supplier_registration_opportunities.jurisdiction` CHECK gains `'corporate'` (Supabase: drop/re-add CHECK; SQLite: table rebuild per the 0007 pattern) | Phase F 0006/0007 |
| `0011_manufacturer_matching` | **3d** | `manufacturer_capabilities`, `supplier_matches` (2 tables) | 0008 (`product_categories`, companies) |
| — | **3e** | Dashboard surfaces only — **no migration** | 3b–3d |

Stage dependencies: 3a → 3b → {3c ∥ 3d} → 3e. 3c is independent of 3b/3d and
may run in parallel; 3e requires all three.

### Core table definitions (brand isolation via composite FKs — correction 3)

```
product_categories (shared config)
  slug pk, label text, brand_relevance jsonb, active boolean default true

company_roles (shared)
  company_id → companies, role text check (9 roles: prime_contractor,
  tender_winner, project_developer, distributor, importer, wholesaler,
  corporate_procurement, institutional_purchasing, manufacturer),
  source_id → sources not null, unique(company_id, role, source_id)

product_requirements (shared)
  id, buyer_company_id → companies, award_lot_id → award_lots null,
  category_slug → product_categories, description text,
  specifications jsonb, quantity numeric null, unit text null,
  target_price numeric null, currency text null,
  target_delivery_date date null,
  demand_class text check ('confirmed','publicly_announced','inferred','potential'),
  source_id → sources not null

commercial_opportunities (brand-scoped)
  id, brand_id → brands,
  buyer_company_id → companies,
  requirement_id → product_requirements null,
  award_lot_id → award_lots null,
  registration_opportunity_id → supplier_registration_opportunities null,
  primary_contact_id null,
  origin text check ('contract_driven','independent_demand','vendor_registration','manual'),
  stage text check (14 stages: discovered, researching, qualified,
    contact_identified, contact_approved, outreach_ready, rfq_received,
    sourcing, supplier_matched, quotation_submitted, negotiation,
    purchase_order, won, lost),
  demand_class text check (…) not null default 'potential',
  estimated_value numeric null, currency text null,
  value_basis text null check ('rfq','quotation','published_price','manual_estimate'),
  estimated_quantity numeric null, target_delivery_date date null,
  commercial_fit numeric null,           -- 0–100, explainable
  confidence numeric null,               -- 0–1, SEPARATE from fit
  score_explanation jsonb,
  next_action text, owner_user_id → profiles null,
  human_decision_at timestamptz null,
  unique(brand_id, requirement_id),
  unique(id, brand_id),                  -- composite FK target
  foreign key (primary_contact_id, brand_id)
    references contacts (id, brand_id) on delete restrict   -- 0007 lesson:
    -- a contact referenced by an opportunity cannot be deleted out from
    -- under it; SET NULL on a composite would try to null brand_id

opportunity_events (brand-scoped)
  id, opportunity_id, brand_id, field, old_value, new_value, created_at,
  foreign key (opportunity_id, brand_id)
    references commercial_opportunities (id, brand_id) on delete cascade

rfqs (brand-scoped)
  id, opportunity_id, brand_id, received_at, reference text null,
  specifications jsonb, quantities jsonb, target_price numeric null,
  currency text null, response_deadline timestamptz null,
  source_id → sources null,
  status text check ('received','in_preparation','responded','expired','withdrawn'),
  unique(id, brand_id),
  foreign key (opportunity_id, brand_id)
    references commercial_opportunities (id, brand_id) on delete cascade

quotations (brand-scoped)
  id, opportunity_id, rfq_id null, brand_id,
  items jsonb, total_amount numeric null, currency text null,
  status text check ('draft','submitted','under_negotiation','accepted','rejected','expired'),
  submitted_at timestamptz null, notes text,
  foreign key (opportunity_id, brand_id)
    references commercial_opportunities (id, brand_id) on delete cascade,
  foreign key (rfq_id, brand_id)
    references rfqs (id, brand_id) on delete restrict      -- 0007 lesson again

manufacturer_capabilities (shared)
  company_id → companies, category_slug → product_categories,
  attributes jsonb,    -- factory identity, certifications, capacity, MOQ,
                       -- lead time, packaging, shipping options
  source_id → sources not null,
  unique(company_id, category_slug, source_id)

supplier_matches (brand-scoped decisions over shared data)
  requirement_id → product_requirements,
  manufacturer_company_id → companies,
  brand_id → brands,
  match_score numeric, match_explanation jsonb,
  price_position text null, quality_notes text null,
  compliance_notes text null, delivery_notes text null,
  status text default 'new',             -- human decision, preserved on rerun
  unique(requirement_id, manufacturer_company_id, brand_id)
```

**Composite-FK brand isolation — protected relationships (correction 3):**

| Relationship | Constraint | Delete semantics |
|---|---|---|
| opportunity → primary contact | `FK (primary_contact_id, brand_id) → contacts(id, brand_id)` | RESTRICT (contact cannot vanish under an opportunity) |
| RFQ → opportunity | `FK (opportunity_id, brand_id) → commercial_opportunities(id, brand_id)` | CASCADE (dies with its opportunity, same brand only) |
| quotation → opportunity | `FK (opportunity_id, brand_id) → commercial_opportunities(id, brand_id)` | CASCADE |
| quotation → RFQ | `FK (rfq_id, brand_id) → rfqs(id, brand_id)` | RESTRICT |
| opportunity event → opportunity | `FK (opportunity_id, brand_id) → commercial_opportunities(id, brand_id)` | CASCADE |
| supplier match → brand + manufacturer | `brand_id → brands`, `manufacturer_company_id → companies`, `unique(requirement, manufacturer, brand)` | manufacturer is global (shared asset) — cross-brand *visibility* is blocked by RLS, and the triple-unique prevents duplicate matches per brand |

**Database-level proof (acceptance tests, both drivers):** insert attempts
pairing Brand A's opportunity with Brand B's contact / RFQ / quotation /
event must be rejected by the composite FK (same pattern as the Phase F
coverage cross-brand tests); cross-brand reads blocked by RLS live tests
with real JWTs. `unique(id, brand_id)` on `contacts` is additive and safe
(existing PK already guarantees id uniqueness).

RLS: shared tables (awards, lots, roles, categories, requirements,
capabilities) — member read, service-role write (tender pattern). Brand
tables — `is_brand_member(brand_id)` with preserved human decisions
(stage, match status). SQLite mirror with identical semantics.

---

## 9. Commercial scoring model

`commercial_fit` (0–100) = weighted sum of eleven components, each 0–1 with
recorded rationale in `score_explanation`:

| Component | Weight (default) | Evidence source |
|---|---|---|
| Demand evidence | 15 | demand_class: confirmed 1.0, publicly_announced 0.75, inferred 0.35, potential 0.15 |
| Buyer credibility | 10 | account_profiles, qualification_scores, track record |
| Buyer purchasing authority | 8 | contacts.authority_class (decision_maker 1.0 → generic 0.1) |
| Product match | 12 | category keyword match vs brand profile |
| Quantity & commercial value | 8 | evidenced values only; null → neutral 0.3, never invented |
| Buyer accessibility | 8 | verified contact channels |
| Supplier availability | 10 | supplier_matches for the requirement |
| Regulatory feasibility | 10 | Phase F eligibility engine verdict |
| Shipping feasibility | 7 | manufacturer capability evidence |
| Expected gross margin | 7 | evidenced price points; null → neutral |
| Time sensitivity | 5 | deadlines vs lead times |

Weights in brand `scoring_config` (existing per-brand pattern).

**Hard rules:**
- `confidence` (0–1) computed separately from evidence completeness and
  freshness; never merged into fit.
- **Fit never upgrades demand class**; class changes only with evidence +
  event log.
- Inferred demand caps fit at 60, potential at 40.
- `estimated_value` requires `value_basis`; award/contract values never flow
  into opportunity value (§6).

---

## 10. Global source/provider matrix

| Source | Coverage | Data | Method | Cost |
|---|---|---|---|---|
| eTenders ZA (existing) | ZA national/provincial | tenders + award results | public JSON API | free |
| PPIP KE (existing) | Kenya | tenders + award status | public JSON API | free |
| UNGM | global/multilateral | notices, awards, vendor registration | public pages/API | free |
| TED (EU) | EU + institutions | notices, contract-award notices | public search/API | free |
| SAM.gov | US federal | opportunities, awards, entity registration | public API (free key) | free |
| World Bank procurement | global projects | notices + contract awards | public pages | free |
| AfDB | Africa projects | notices + awards | public pages (403 to bots — manual/assisted) | free |
| PRAZ ZW, GHANEPS GH, PPRA TZ/BW, CPB NA, ZPPA ZM | national Africa | registration + awards | portal checks, manual/CSV | free |
| Corporate/mining vendor portals | Africa/global corporates | supplier onboarding, procurement pages | robots-compliant checks + manual | free |
| GDELT (existing) | global news | expansion/demand signals | free API (rate-limited; shared-IP unreliable) | free |
| Company websites (existing) | global | teams, projects, supplier pages | permitted extraction | free |
| Public directories | global | company identity, distributors/importers | manual/CSV | free |

## 11. Free vs paid providers

**Free-first is permanent.** At $0: official public sources, permitted
website research, CSV imports, manual research, existing free providers.
All Block 3 capabilities are deterministic and run at $0.

**Paid stays optional:** Hunter.io / Apollo.io (contact
discovery/verification) evaluated in the Phase D analysis; pricing/limits
**NEEDS VERIFICATION** before commitment. Any paid provider registers in
`provider_settings` with cost caps; none is required for Block 3.

---

## 12. Testing and acceptance criteria

Per stage, each must pass before the next begins:

1. **Schema parity**: migrations apply on Supabase + SQLite; identical CHECK
   semantics; RLS live tests with real JWTs (anon denied, cross-brand
   isolation, shared-table write blocks).
2. **Award identity (correction 2)**: multi-winner, multi-lot, multi-notice
   fixtures; unresolved winners stay null; **triple ingestion rerun produces
   zero duplicates** on every identity tier; `source_id` is never the
   dedupe key (two notices from distinct sources with the same portal id
   dedupe; the same notice re-fetched with a new source row still dedupes).
3. **Brand isolation (correction 3)**: every composite-FK pair in §8
   rejects cross-brand inserts on BOTH drivers; live RLS suite extended.
4. **Buyer authority (correction 4)**: generic inboxes classify `generic` or
   null — never `decision_maker`; classification requires published title +
   source; verification timestamps recorded.
5. **Demand integrity (correction 5)**: pipeline creation from an award
   leaves `estimated_value` null; `estimated_value` without `value_basis`
   rejected; `confirmed` classification requires an RFQ or sourced buyer
   statement (attempted confirmation from inference alone fails).
6. **Two routes (correction 6)**: route A (award-linked) and route B
   (independent) opportunities coexist in one pipeline with correct origins
   and identical scoring behaviour.
7. **Pipeline integrity**: human stage transitions (human_decision_at +
   event); one opportunity per brand per requirement; fit caps enforced.
8. **Regression**: full local suite, all live Supabase suites, TypeScript,
   production build, browser smoke tests; `getMonthlySpendCents()` = $0.

## 13. Implementation stages

| Stage | Scope | Migration | Depends on |
|---|---|---|---|
| **3a — Awards & buyer intelligence** | award ingestion (tiered identity), lot/winner resolution, buyer-authority columns + classifier, product categories, award→research job | `0008` | design acceptance |
| **3b — Opportunity pipeline & scoring** | opportunities, events, RFQs, quotations, human-gated stage service, scoring engine with caps | `0009` | 3a |
| **3c — Vendor registration expansion** | `'corporate'` jurisdiction, corporate programme discovery feeding Phase F assessment | `0010` | independent (∥ 3b) |
| **3d — Manufacturer & matching** | capabilities, matches, multi-factor matching engine, China-first manual/CSV seeding | `0011` | 3a (categories) |
| **3e — Dashboard surfaces** | pipeline board, award feed, buyer research, matching views | none | 3b–3d |

Each stage: feature-branch commit, full regression, report, **STOP for
acceptance** — same discipline as Blocks 1–2.

## 14. Risks and limitations

- **Award data availability**: not all portals publish winners/lots/values;
  unresolved stays unresolved; coverage reported honestly per portal.
- **Identity tier 3 fallback** can merge two genuinely distinct notices only
  if portal, tender, normalized title AND date all coincide — acceptable
  residual risk, documented, monitored via duplicate warnings.
- **AfDB and some corporate portals block automation** — manual/assisted
  paths; no circumvention.
- **Manufacturer intelligence starts thin** — manual/CSV China-first
  seeding; no free large-scale manufacturer API exists.
- **Conservative inference** — fit caps may underrank genuine opportunities
  until evidence arrives; intentional (never fabricate demand).
- **GDELT reliability** on shared IPs remains limited.
- **Nulls over invention** — values/quantities are null unless published;
  scoring treats nulls as neutral, never zero.
- **No email sending** at any stage without explicit authorization; the
  pipeline stops at `outreach_ready`.

---

*End of design v2. Awaiting review; no implementation code has been written
for Block 3; no existing migration has been modified; nothing merged.*
