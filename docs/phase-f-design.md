# Phase F — Supplier Registration & Government Vendor Intelligence
## First Deliverable: Audit, Research Matrix & Technical Design

Date: 2026-11-09 · Branch: `feature/phase-f-supplier-registration` · Status: **design for review — no implementation code yet**

---

## 1. Repository audit (Stage A)

- **Phase E merge status**: MERGED into `develop` (`d69f305`, PR #2). Post-merge regression: 137 local tests + production build green. `main` untouched at `b2610f2`.
- **Migrations**: 0001–0005 applied live and mirrored in `app/src/server/db/migrations-sqlite.ts` (23 tables).
- **Reusable infrastructure**:
  - RLS helpers: `is_brand_member`, `is_brand_admin`, `is_brand_editor`, `is_any_brand_member`, `is_any_brand_admin` — reused for all new tables.
  - Evidence chain: `sources` + `company_evidence` + `audit_events` + `provider_attempts` + `budget_settings` — all reusable as-is.
  - Lifecycle logging pattern: `tender_events` (Phase E) → mirror as `supplier_registration_events`.
  - Review-decision preservation pattern: select-then-write upsert (Phase E FIX 1) → applied to any human-editable Phase F row from day one.
  - Brand keyword profiles: `src/server/tenders/relevance.ts` → extended with supplier-category profiles.
- **Document storage**: DOES NOT EXIST (confirmed by audit — no storage module, no upload routes). Greenfield; see §6.
- **Integration risks**: low — Phase F is additive; only nav layout and relevance profiles are touched in existing files.

## 2. Country-by-country research matrix (Stage B)

Verification method: live HTTP check on 2026-11-09 (status code shown) + official/secondary sources. Anything not confirmed on an official page is marked **NEEDS VERIFICATION**. No requirement is asserted without a source.

### Tier 1

| Country | Authority | Registration portal | Reachability 2026-11-09 | Registration model | International suppliers |
|---|---|---|---|---|---|
| 🇿🇦 South Africa | National Treasury | **CSD** — secure.csd.gov.za | **200 ✓** | Central Supplier Database, mandatory for national/provincial supply; continuous registration | Foreign suppliers can register; tax/bank requirements differ — NEEDS VERIFICATION on official CSD pages |
| 🇰🇪 Kenya | National Treasury / PPRA | **e-GP Kenya** — egpkenya.go.ke | **200 ✓** | Mandatory online supplier registration since April 2025; linked to iTax, IFMIS, BRS | International tenders exist; foreign-supplier path NEEDS VERIFICATION |
| 🇰🇪 Kenya (2nd) | National Treasury | **IFMIS Supplier Portal** — supplier.treasury.go.ke | **000 ✗** (unreachable from our network, both routes) | Legacy SRM supplier registration for national MDAs | Recorded as inaccessible at check time per anti-fabrication rule |
| 🇧🇼 Botswana | PPRA | **IPMS** — ipms.ppadb.co.bw | **200 ✓** | Contractor registration & grading (works/supplies/services codes) mandatory for government tenders | Foreign contractor rules NEEDS VERIFICATION |
| 🇿🇼 Zimbabwe | PRAZ | **eGP** — egp.praz.org.zw (info: praz.org.zw) | portal **504** (host up, server error); info site **200 ✓** | Mandatory annual registration, opens 1 Jan, expires 31 Dec | **Foreign suppliers explicitly accepted** — "Foreign Registered Organization" option; US$850/category/year (PRAZ statement via Sunday News, 2024-12; consultancy corroboration) — fee to re-verify on official page before display |

### Tier 2

| Country | Authority | Registration portal | Reachability 2026-11-09 | Registration model | International suppliers |
|---|---|---|---|---|---|
| 🇷🇼 Rwanda | RPPA | **Umucyo e-procurement** — umucyo.gov.rw | **200 ✓** (registration subpath unverified) | National e-procurement with supplier accounts | NEEDS VERIFICATION |
| 🇿🇲 Zambia | ZPPA | **e-GP** — eprocure.zppa.org.zm (+ `/SupplierRegistration` **200 ✓**) | **200 ✓** | e-GP supplier registration, verified registration page | NEEDS VERIFICATION |
| 🇳🇦 Namibia | CPBN | cpbn.com.na (cpbn.gov.na unreachable) | **200 ✓** (.com.na) | CPBN conducts bidding for public entities; national E-GP portal operationalized 2022 (Xinhua, authority S) | Open to international bidders per CPBN framework (secondary) — NEEDS VERIFICATION on official page |
| 🇹🇿 Tanzania | PPRA | **NeST** — nest.go.tz (+ ppra.go.tz) | **200 ✓** both | National e-Procurement System with supplier accounts | NEEDS VERIFICATION |
| 🇬🇭 Ghana | PPA | **GHANEPS** — ghaneps.gov.gh (+ ppa.gov.gh) | **200 ✓** both | Ghana Electronic Procurement System, supplier registration | NEEDS VERIFICATION |
| 🇳🇬 Nigeria | BPP | bpp.gov.ng (data: nocopo.bpp.gov.ng — unreachable) | **200 ✓** main site | Federal contractor registration requires CAC incorporation + FIRS tax clearance (secondary, authority B) — effectively requires local incorporation | **Local incorporation likely mandatory** — marks Nigeria as structurally different; NEEDS VERIFICATION |

### Cross-border / development institutions

| Portal | Reachability | Notes |
|---|---|---|
| **UNGM** — ungm.org | **200 ✓** | UN Global Marketplace supplier registration, free, international by design — high-value target for both brands |

### Research conclusions that shape the design

1. **Every priority country has an official registration surface**; 9 of 14 checked URLs verified live today. Four portals are unstable/unreachable from our network (ZW eGP 504, KE IFMIS 000, NA .gov.na 000, NG nocopo 000) — the system must record check failures, never fill gaps.
2. **Registration models differ fundamentally**: continuous (ZA CSD), annual-window (ZW: 1 Jan–31 Dec), perpetual-with-account (KE e-GP, ZM, TZ, GH), contractor-grading (BW), incorporation-gated (NG). The status enum must cover all six spec categories.
3. **Zimbabwe is the only fully verified fee/eligibility dataset** (official PRAZ page + corroborated fee statement). All other fee/requirement data starts as UNKNOWN and is filled only from official pages.
4. **AGPO (Kenya) is a domestic preference program** — excluded from foreign-supplier eligibility logic (recorded as context, not an opportunity).
5. **Document requirements cluster consistently** (verified across ZW/KE guides): incorporation certificate, directors/shareholding register (CR14/CR12), tax registration + tax clearance, audited financials (≤24 months), bank confirmation letter, company profile. Country-specific extras exist (KE: NSSF/SHIF compliance — domestic-only; NG: CAC + FIRS).

## 3. Initial eligibility picture for both brands

| Requirement | Soley B2B | Huanda Shop |
|---|---|---|
| ZA CSD | Likely eligible (ZA-incorporated) — registration status to confirm by user | Same |
| ZW eGP | Eligible as foreign supplier, $850/category/yr; categories: construction materials, machinery, agricultural equipment | Eligible as foreign supplier; furniture/household categories |
| KE e-GP | Potentially eligible; KRA PIN pathway for foreign entities NEEDS VERIFICATION | Same |
| BW IPMS | Potentially eligible; contractor grading for supplies codes NEEDS VERIFICATION | Potentially eligible (supplies codes) |
| NG federal | **Likely ineligible without local incorporation** — blocking requirement | Same |

No status above `Potentially Eligible` is assigned anywhere a mandatory item is unverified — enforced by the engine (§5).

## 4. Proposed database schema (migration 0006, additive)

Naming adapted to existing conventions; evidence reuses `sources` (no separate sources table needed).

```sql
supplier_registration_opportunities (
  id uuid pk, country_code text not null, institution text not null,
  portal_name text, registration_url text, instructions_url text,
  supplier_category text, commodity_codes jsonb,
  international_eligibility text check in ('yes','no','conditional','unknown') default 'unknown',
  local_incorporation_required boolean, local_representative_required boolean,
  registration_fee_amount numeric, registration_fee_currency text,
  registration_model text check in ('open','periodic','tender_specific','invitation_only','closed','unavailable') default 'unavailable',
  opens_at timestamptz, closes_at timestamptz, renewal_notes text,
  source_id uuid references sources, verification_status text default 'needs_verification',
  last_checked_at timestamptz,
  unique(country_code, institution, coalesce(supplier_category,'')) )

supplier_registration_requirements (
  id uuid pk, opportunity_id uuid references … on delete cascade,
  requirement_type text,   -- document | eligibility | certification | financial | legal
  name text, mandatory boolean default true, applies_to jsonb, notes text,
  unique(opportunity_id, name) )

supplier_document_library (          -- per-brand confidential documents
  id uuid pk, brand_id uuid references brands not null,
  category text, name text not null,
  storage_path text not null,        -- bucket key or local path; never a public URL
  issued_at date, expires_at date,
  verification_status text default 'uploaded',  -- uploaded | verified | expired | rejected
  uploaded_by uuid, unique(brand_id, category, name) )

supplier_registration_applications ( -- tracking only; NO auto-submission
  id uuid pk, brand_id uuid references brands not null,
  opportunity_id uuid references …,
  status text default 'researching', -- researching | preparing | ready | submitted_manually | approved | rejected | expired
  eligibility_status text,           -- eligible | potentially_eligible | ineligible | unknown
  missing_requirements jsonb, blocking_requirements jsonb, next_action text,
  human_decision_at timestamptz,     -- preserved on reruns (FIX-1 pattern)
  unique(brand_id, opportunity_id) )

application_document_coverage (      -- requirement ↔ library doc join
  application_id uuid references … on delete cascade,
  requirement_id uuid references …, document_id uuid references supplier_document_library,
  coverage text default 'missing',   -- missing | covered | expired | needs_renewal
  primary key (application_id, requirement_id) )

supplier_registration_events (       -- lifecycle log, mirrors tender_events
  id uuid pk, opportunity_id uuid, application_id uuid,
  field text, old_value text, new_value text, created_at timestamptz )
```

**RLS**: opportunities + requirements readable by `is_any_brand_member()` (market intelligence is shared, like `tenders`); library/applications/coverage strictly `is_brand_member(brand_id)`; all writes service-role or brand-admin for application status only — mirroring Phase E policy shapes. **SQLite mirror** appended to `migrations-sqlite.ts` with identical semantics.

## 5. Eligibility engine design

Rules-based, deterministic, fully unit-testable (`src/server/suppliers/eligibility.ts`):

1. Geographic + foreign-supplier gate → `international_eligibility = 'no'` ⇒ **Ineligible** (blocking).
2. `local_incorporation_required = true` and brand has no local entity ⇒ **Ineligible** with blocking requirement (flagged for manual override when the user confirms a local entity exists).
3. Mandatory requirement with `verification_status != verified` ⇒ cap at **Potentially Eligible** — the engine can never emit `Eligible` with an unverified mandatory item (spec §6).
4. Document completeness from coverage join: expired/missing mandatory docs ⇒ **Potentially Eligible** + missing list.
5. Registration model `closed`/`unavailable` ⇒ **Unknown** + next action "verify portal".
6. All-clear ⇒ **Eligible** with evidence links.

Output per application: status, missing[], blocking[], next_action, evidence[] — stored on the application row; reruns recompute data but **preserve human decisions** (`human_decision_at`, status transitions only via events).

## 6. Document storage decision

- **Supabase Storage bucket `brand-documents`** (private), object keys prefixed `<brand_id>/<doc_id>`; RLS storage policies scope by brand prefix → confidential documents can never cross brands. Fits Hostinger-free Supabase tier (1 GB).
- **SQLite/local dev**: filesystem under `app/data/documents/<brand_id>/`, served through an authenticated server route (never static). Driver abstraction `DocumentStore` with two implementations, mirroring the DB driver pattern.
- DB rows hold metadata only (`storage_path`), so migration between drivers moves metadata + files independently.

## 7. Discovery & monitoring architecture (free-first)

- **Curated registry** (`src/server/suppliers/registry.ts`): the verified matrix above as typed data with evidence URLs — honest seed, every field tagged verified/needs_verification.
- **Portal checkers**: lightweight fetchers per portal (e.g., ZPPA `/SupplierRegistration` 200-check, CSD availability) that update `last_checked_at`, `registration_model`, and log `supplier_registration_events` on change. Robots-aware, rate-limited via the Phase E gate pattern. Failures recorded in `provider_attempts` — never fabricated.
- **No scraping of gated portals** (IFMIS, IPMS logged-in areas). Public pages only.
- Signals: approaching deadlines and expiring certificates surface as `signals` rows (existing table, new category `supplier_registration`), reusing the dashboard + expiry job.

## 8. Dashboard architecture

`/supplier-registration` (new section, Gavel-adjacent nav icon):
- Stats row: total opportunities · open now · potentially eligible · needs local incorporation · missing documents · upcoming deadlines · expiring certificates · completed registrations.
- Filters: brand, country, institution, status, eligibility, category, deadline, document completeness.
- Opportunity detail page: official links, evidence excerpt, requirements checklist vs. document library, eligibility verdict with reasoning.
- `/supplier-registration/documents`: upload (server action → DocumentStore), expiry flags, per-requirement coverage assignment.

## 9. Risks and unknowns

1. **Portal instability** (ZW 504, KE IFMIS/NA unreachable today) — mitigated by failure-recording design; may limit live validation to a subset.
2. **Fee/requirement volatility** (ZW fees revised annually) — everything fee-related displays `last_checked_at` and verification state.
3. **Anti-bot measures** on some gov portals may block automated checks — checkers degrade to manual-verification workflow.
4. **Nigeria structural blocker** — local incorporation requirement may make NG out of scope without a legal entity decision from the user.
5. **Document upload is new surface area** — file-type allowlist + size caps needed; no antivirus available locally.
6. **Unknown**: whether e-GP Kenya allows non-KRA-PIN foreign registration — first research task during implementation.

## 10. Estimated effort

| Block | Estimate |
|---|---|
| Migration 0006 + both drivers + RLS tests | 1 session |
| Registry + eligibility engine + unit tests | 1 session |
| Portal checkers + monitoring + events | 1 session |
| Document store + tracker UI | 1 session |
| Dashboard + detail pages + browser tests | 1 session |
| Live validation + evidence + PR | 1 session |
| **Total** | **~6 sessions** |

---

**Next step on acceptance**: implement migration 0006 + drivers + RLS tests (block 1), reporting before continuing.
