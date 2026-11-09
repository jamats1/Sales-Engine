# Phase F — Supplier Registration & Government Vendor Intelligence
## First Deliverable v2: Audit, Research Matrix & Technical Design (Global Coverage)

Date: 2026-11-10 · Branch: `feature/phase-f-supplier-registration` · Status: **Block 1 accepted (`a787783`); Block 2 implemented — country registry, brand relevance profiles, deterministic eligibility engine, assessment service; all tests green (188 local + 35 live)**

> v2 incorporates the **Global Coverage Requirement** (2026-11-09): worldwide scope, no hardcoded country whitelist, modular country adapters, manual/CSV fallback for un-adapted countries. The ten African countries are initial research **priorities, not restrictions**.

---

## 1. Repository audit (Stage A)

- **Phase E merge status**: MERGED into `develop` (`d69f305`, PR #2). Post-merge regression: 137 local tests + production build green. `main` untouched at `b2610f2`.
- **Migrations**: 0001–0005 applied live and mirrored in `app/src/server/db/migrations-sqlite.ts` (23 tables).
- **Reusable infrastructure**:
  - RLS helpers: `is_brand_member`, `is_brand_admin`, `is_brand_editor`, `is_any_brand_member`, `is_any_brand_admin`.
  - Evidence chain: `sources` + `company_evidence` + `audit_events` + `provider_attempts` + `budget_settings`.
  - Lifecycle logging: `tender_events` pattern → `supplier_registration_events`.
  - Review-decision preservation: select-then-write upsert (Phase E FIX 1) — applied to all human-editable Phase F rows from day one.
  - Per-brand relevance pattern: `tender_brand_relevance` → `supplier_registration_brand_relevance`.
  - Rate-limit gate: Phase E GDELT promise-chain gate → reused by all Phase F fetchers.
- **Document storage**: DOES NOT EXIST (confirmed) — greenfield, see §7.
- **Integration risks**: low — additive migration; only nav layout and brand profiles touched in existing files.

## 2. Geographic scope (amendment compliance)

- **No Africa-only restriction, no hardcoded whitelist.** Countries are **data, not code**: a `country_registry` config table/JSON drives coverage; any ISO-3166 country can be added by configuration + optional provider adapter.
- **The absence of an adapter never blocks a country**: three code-free entry paths are first-class features — (a) manual research entry form, (b) URL registration (paste official portal URL → evidence row), (c) CSV import. Adapters only automate what these paths can already do.
- **Eligibility is per-opportunity evidence**, never inferred from region: `international_accepted | international_conditional | local_incorporation_mandatory | local_representative_mandatory | unknown` — never classified accessible without a source.

## 3. Research matrix (Stage B)

Verification: live HTTP checks on 2026-11-09 (status shown). Unconfirmed details are **NEEDS VERIFICATION**; nothing asserted without a source.

### 3a. Global / multilateral sources (verified today)

| Source | URL | Status | Notes |
|---|---|---|---|
| UN Global Marketplace | ungm.org | **200 ✓** | Free supplier registration, international by design — top target for both brands |
| EU TED | ted.europa.eu | **202 ✓** | EU tenders + eSenders; supplier profiles via TED account |
| World Bank procurement | projects.worldbank.org/en/projects-operations/procurement | **200 ✓** | Project procurement notices; supplier registration per project |
| African Development Bank | afdb.org/.../procurement | **200 ✓** | Procurement plans + notices |
| Asian Development Bank | adb.org/business/operational-procurement | **403** (bot protection) | Reachable in browser; automated checks may be blocked — recorded |
| US SAM.gov | sam.gov | **200 ✓** | US federal entity registration; foreign entities register with NCAGE code — conditional international access |
| UK Contracts Finder | contractsfinder.service.gov.uk | **200 ✓** | Below-threshold England + devolved notices |
| UK Find a Tender | find-tender.service.gov.uk | **200 ✓** | Above-threshold UK notices; supplier registration via Find a Tender account |
| CanadaBuys | canadabuys.canada.ca | **200 ✓** | Canada federal procurement + supplier registration (SAP Ariba-based) |
| AusTender | tenders.gov.au | **200 ✓** | Australian federal; ATM reporting |
| NZ GETS | gets.govt.nz | **200 ✓** | NZ Government Electronic Tenders Service, free supplier registration |

### 3b. Africa — initial priority countries (from v1, verified today)

| Country | Portal | Status | Model | International suppliers |
|---|---|---|---|---|
| 🇿🇦 South Africa | secure.csd.gov.za | **200 ✓** | Continuous, central database | Accepted; tax/bank specifics NEEDS VERIFICATION |
| 🇰🇪 Kenya | egpkenya.go.ke · supplier.treasury.go.ke | **200 ✓** / **000 ✗** | Mandatory e-GP registration since 2025-04 | Foreign pathway NEEDS VERIFICATION |
| 🇧🇼 Botswana | ipms.ppadb.co.bw | **200 ✓** | Contractor registration & grading | NEEDS VERIFICATION |
| 🇿🇼 Zimbabwe | egp.praz.org.zw · praz.org.zw | **504** / **200 ✓** | Annual window (1 Jan–31 Dec), mandatory | **Accepted** — foreign org option; US$850/category/yr (PRAZ statement 2024-12, re-verify before display) |
| 🇿🇲 Zambia | eprocure.zppa.org.zm (+`/SupplierRegistration` **200 ✓**) | **200 ✓** | e-GP account registration | NEEDS VERIFICATION |
| 🇷🇼 Rwanda | umucyo.gov.rw | **200 ✓** | e-procurement accounts | NEEDS VERIFICATION |
| 🇳🇦 Namibia | cpbn.com.na | **200 ✓** | CPBN bidding + national E-GP | Open per framework (secondary) — NEEDS VERIFICATION |
| 🇹🇿 Tanzania | nest.go.tz · ppra.go.tz | **200 ✓** | NeST supplier accounts | NEEDS VERIFICATION |
| 🇬🇭 Ghana | ghaneps.gov.gh · ppa.gov.gh | **200 ✓** | GHANEPS supplier registration | NEEDS VERIFICATION |
| 🇳🇬 Nigeria | bpp.gov.ng | **200 ✓** | Federal contractor registration | **Local incorporation likely mandatory** (CAC + FIRS, secondary) — NEEDS VERIFICATION |

### 3c. Research conclusions

1. **Every checked region has at least one verified live official surface** (21 of 25 URLs checked today returned 200/202). Unreachable/blocked: ZW eGP (504), KE IFMIS (000), NA `.gov.na` (000), NG NOCOPO (000), ADB (403) — recorded as failures, never gap-filled.
2. **Registration models vary globally**: continuous (ZA, UNGM), annual window (ZW), account-perpetual (KE, ZM, GH, TED, GETS), entity-registration with prerequisites (SAM.gov: NCAGE + UEI), contractor grading (BW), incorporation-gated (NG, partially SAM.gov).
3. **Document requirements cluster consistently worldwide**: incorporation certificate, directors'/shareholding register, tax registration + clearance, audited financials, bank confirmation, company profile; country extras (KE: NSSF/SHIF — domestic only; US: NCAGE; NG: CAC).
4. **AGPO (Kenya)** is a domestic preference program — excluded from foreign-supplier eligibility.
5. **Zimbabwe** remains the only fully verified fee dataset; all other fees start UNKNOWN.

## 4. Initial eligibility picture (unchanged from v1, both brands)

| Requirement | Soley B2B | Huanda Shop |
|---|---|---|
| UNGM | Eligible by design (international, free) — register directly | Same |
| ZA CSD | Likely eligible (ZA-incorporated) — confirm with user | Same |
| ZW eGP | Eligible as foreign supplier, $850/category/yr | Same |
| SAM.gov | Conditional: NCAGE + UEI obtainable for foreign entities; far more paperwork | Same |
| NG federal | Likely ineligible without local incorporation — blocking | Same |

No status above `Potentially Eligible` while any mandatory item is unverified — enforced by the engine.

## 5. Proposed database schema (migration 0006, additive)

v2 changes: region/jurisdiction fields, 5-state eligibility enum, per-brand relevance table, expanded global-eligibility columns.

```sql
supplier_registration_opportunities (
  id uuid pk,
  country_code text not null,              -- ISO-3166 alpha-2; any country, no whitelist
  region text,                             -- africa | asia | europe | north_america | south_america | middle_east | oceania | multilateral
  jurisdiction text,                       -- national | state_province | municipal | soe | institutional
  institution text not null, portal_name text,
  registration_url text, instructions_url text,
  supplier_category text, commodity_codes jsonb,
  -- global eligibility evidence fields (all nullable → UNKNOWN when unverified)
  eligibility_class text default 'unknown'
    check in ('international_accepted','international_conditional',
              'local_incorporation_mandatory','local_representative_mandatory','unknown'),
  accepted_supplier_countries jsonb,       -- null = unknown/unrestricted-unverified
  local_incorporation_required boolean, local_representative_required boolean,
  local_tax_registration_required boolean, international_bank_accepted boolean,
  local_language_required boolean, required_certifications jsonb,
  registration_fee_amount numeric, registration_fee_currency text,
  registration_duration text, renewal_notes text,
  registration_model text default 'unavailable'
    check in ('open','periodic','tender_specific','invitation_only','closed','unavailable'),
  opens_at timestamptz, closes_at timestamptz,
  source_id uuid references sources,
  verification_status text default 'needs_verification',
  last_checked_at timestamptz,
  -- implemented: supplier_category text not null default '' (plain composite UNIQUE;
  -- Postgres forbids expressions in table-level UNIQUE constraints)
  unique(country_code, institution, supplier_category),
  -- implemented CHECK sro_verified_needs_evidence:
  -- verification_status='verified' requires source_id is not null and last_checked_at is not null
  )

supplier_registration_requirements (
  id uuid pk, opportunity_id uuid references … on delete cascade,
  requirement_type text, name text, mandatory boolean default true,
  applies_to jsonb, notes text, unique(opportunity_id, name) )

supplier_registration_brand_relevance (    -- mirrors tender_brand_relevance
  id uuid pk, opportunity_id uuid references … on delete cascade,
  brand_id uuid references brands not null,
  matched_categories jsonb, relevance text, -- high | medium | low | null (neither brand forced)
  status text default 'new',               -- new | reviewed | dismissed | accepted (human, preserved)
  unique(opportunity_id, brand_id) )

supplier_document_library (                -- per-brand confidential documents
  id uuid pk, brand_id uuid references brands not null,
  category text, name text not null, storage_path text not null,
  -- implemented CHECK sdl_path_brand_prefixed: storage_path must start with '<brand_id>/'
  issued_at date, expires_at date,
  verification_status text default 'uploaded', -- uploaded | verified | expired | rejected
  uploaded_by uuid, unique(brand_id, category, name), unique(id, brand_id) )

supplier_registration_applications (       -- tracking only; NO auto-submission
  id uuid pk, brand_id uuid references brands not null,
  opportunity_id uuid references …,
  status text default 'researching',
  eligibility_status text,                 -- eligible | potentially_eligible | ineligible | unknown
  missing_requirements jsonb, blocking_requirements jsonb, next_action text,
  human_decision_at timestamptz, unique(brand_id, opportunity_id), unique(id, brand_id) )

application_document_coverage (
  -- implemented: denormalized brand_id + composite FKs to applications(id,brand_id)
  -- and supplier_document_library(id,brand_id) so a coverage row can never cross brands
  -- 0007 fix: document FK is ON DELETE RESTRICT (0006's SET NULL would have nulled
  -- brand_id, which is NOT NULL). Linked documents cannot be deleted until their
  -- coverage rows are removed/relinked; unlinked documents delete normally.
  brand_id uuid references brands not null,
  application_id uuid references … on delete cascade,
  requirement_id uuid references …, document_id uuid references supplier_document_library,
  coverage text default 'missing', primary key (application_id, requirement_id) )

supplier_registration_events (             -- lifecycle log, mirrors tender_events
  -- implemented: brand_id uuid null (null = shared-opportunity event, visible to all members)
  id uuid pk, brand_id uuid, opportunity_id uuid, application_id uuid,
  field text, old_value text, new_value text, created_at timestamptz )
```

> **Implemented table count: 7** (opportunities, requirements, brand_relevance, document_library, applications, application_document_coverage, events). Applied to the live project as migration `0006_supplier_registration` on 2026-11-09; RLS enabled on all seven; mirrored in `migrations-sqlite.ts` with identical CHECK semantics. Live RLS suite `rls-phase-f.supabase.test.ts` (6 tests) and SQLite regression suite `supplier-registration.test.ts` (7 tests) pass alongside all pre-existing suites.

**RLS**: opportunities + requirements readable by `is_any_brand_member()` (shared market intelligence, like `tenders`); relevance/library/applications/coverage strictly `is_brand_member(brand_id)`; writes service-role except brand-admin application status. SQLite mirror appended to `migrations-sqlite.ts`, identical semantics.

## 6. Global discovery architecture (country-independent engine)

```
CountryRegistry (config: ISO code, region, adapters[], enabled)
        │
ProviderAdapter interface {           -- modular per source, mirrors tender providers
  name; countries(): string[];        -- [] = multilateral
  discover(): RegistrationLead[];     -- source discovery
  fetchDetails(lead): OpportunityDraft;
  rateLimit(); retryPolicy();         -- via shared gate (Phase E pattern)
  provenance(draft): SourceRef;       -- evidence URL + accessed-at
  detectChanges(existing, draft): FieldChange[];  -- → supplier_registration_events
}
        │
Entry paths (all first-class):
  1. ProviderAdapter automation  (UNGM, TED, SAM.gov, ZPPA, …)
  2. Manual research form        (any country, any source)
  3. URL registration            (paste official URL → opportunity + evidence)
  4. CSV import                  (bulk research onboarding)
        │
Dedupe: unique(country, institution, category) + URL fingerprint;
human review decisions preserved on every rerun (FIX-1 pattern).
```

Initial adapters (priorities, verified today): **UNGM** (free API/pages), **EU TED** (public search API), **SAM.gov** (public opportunities API, free key — evaluate terms before use), **ZPPA e-GP**, **CSD** (public search). All other countries enter via paths 2–4 until adapters are written. **No adapter, no exclusion.**

## 7. Eligibility engine & document store (unchanged core, extended fields)

- Rules-based (`src/server/suppliers/eligibility.ts`): `local_incorporation_mandatory` + no local entity ⇒ Ineligible (blocking); any mandatory unverified ⇒ cap at Potentially Eligible; closed/unavailable ⇒ Unknown; engine can never emit Eligible with unverified mandatory items. New inputs: `accepted_supplier_countries`, `local_tax_registration_required`, `local_language_required`, `international_bank_accepted`.
- **DocumentStore abstraction**: Supabase Storage bucket `brand-documents` (private, keys prefixed `<brand_id>/`, storage RLS by prefix) + local filesystem driver (`app/data/documents/`) behind an authenticated route. Metadata-only rows in `supplier_document_library`. File-type allowlist + size caps.

## 8. Dashboard

`/supplier-registration`:
- **World map** of opportunities (dependency-free SVG world map with per-country counts — no new map library), region and country breakdowns.
- Stats: total · open now · per eligibility class · needs local incorporation · missing documents · upcoming deadlines · expiring certificates · completed registrations.
- Filters: brand, region, country, institution, status, eligibility, category, deadline, document completeness.
- Opportunity detail: official links, evidence excerpt, requirements vs. document library, eligibility verdict with reasoning, per-brand relevance.
- `/supplier-registration/documents`: upload, expiry flags, coverage assignment.
- Brand readiness view: per brand, per country — eligible / potentially eligible / blocked with reasons.

## 9. Risks and unknowns

1. **Portal instability / bot protection** (ADB 403, ZW 504, KE IFMIS/NA/NG-nocopo unreachable today) — failure-recording design; live validation may cover a subset.
2. **Scale of "worldwide"** — mitigated by config-driven registry + manual/CSV paths; adapters added incrementally by evidence of value.
3. **Fee/requirement volatility** — every fee field displays `last_checked_at` + verification state.
4. **Nigeria-style structural blockers** (local incorporation) — surfaced as blocking requirements, not hidden.
5. **Document upload** is new attack surface — allowlist, caps, private bucket only.
6. **Map rendering** — kept dependency-free (SVG); no heavyweight geo library.
7. **Unknowns**: e-GP Kenya foreign registration path; SAM.gov foreign-entity effort; ADB automated access terms.

## 10. Estimated effort

| Block | Estimate |
|---|---|
| Migration 0006 + both drivers + RLS tests | 1 session |
| Country registry + relevance profiles + eligibility engine + unit tests | 1 session |
| UNGM + TED adapters (first two), manual/URL/CSV entry paths | 1–2 sessions |
| Portal checkers + monitoring + events | 1 session |
| Document store + tracker UI | 1 session |
| Dashboard + world map + browser tests | 1 session |
| Live validation + evidence + PR | 1 session |
| **Total** | **~7–8 sessions** |

---

**Next step on acceptance**: implement migration 0006 + drivers + RLS tests (block 1), reporting before continuing.

---

## Block 2 implementation note (2026-11-10, commit pending)

Implemented modules under `app/src/server/suppliers/`:

- `country-registry.ts` — configuration-driven worldwide registry. Any valid
  ISO-3166 alpha-2 resolves to an entry; uncurated countries get a
  null-fact fallback entry (name/region/facts null → engine reports UNKNOWN).
  Eligibility facts live on opportunity records with evidence; the registry
  only carries identity, jurisdiction structure and official research
  starting points. No whitelist anywhere.
- `brand-profiles.ts` — independent registration profiles for `soley-b2b`
  (construction materials, industrial machinery, agricultural equipment,
  solar equipment, automotive parts, infrastructure supplies, building
  products, general wholesale procurement) and `huanda-shop` (furniture,
  homeware, storage, hospitality supplies, office furniture, commercial
  interiors, household products). `entityCountries` is explicit
  configuration (default empty) driving the incorporation rule.
- `relevance.ts` — deterministic matcher (category=high, commodity/context=
  medium, modifiers-only=low, else null). Both/one/neither per brand.
- `eligibility.ts` — deterministic engine implementing all six mandated
  rules with explanation + evidence on every classification; never invents
  eligibility (null facts cap the ceiling).
- `assess.ts` — orchestration service; writes relevance rows for both brands
  and applications only for relevant brands; human decisions preserved via
  the Block 1 repository semantics. Batch `assessAllRegistrationOpportunities`.

Tests: 35 unit + 6 SQLite integration + 2 live Supabase parity tests (same
scenario, both drivers, identical outcomes + decision preservation live).
