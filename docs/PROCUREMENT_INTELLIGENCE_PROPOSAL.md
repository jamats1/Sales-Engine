# Proposal: Free Public Procurement Intelligence Module

**Status:** proposal only — not implemented. Prepared per the Phase 5
authorization (2026-11-09). No code changes are included or approved by this
document.

## 1. Why

Free-mode website enrichment (Phase D + attribution fix) confirmed two things:

1. Public team/contact pages mostly expose **generic role inboxes**
   (info@, sales@, customerservice@) — genuine named purchasing
   decision-makers were almost never published (5 named individuals across
   87 companies, all in investor relations / communications, none buyers).
2. The best buyer signal we found all run was a **published procurement
   inbox** (`procurement@managemgroup.com`) — i.e. companies that run formal
   purchasing publish it in procurement contexts, not on "Our team" pages.

Public procurement channels invert the discovery problem: instead of guessing
who buys, we read who is **actively buying right now** — tenders, supplier
registrations, and contract awards name the buyer, the category, the deadline
and often the responsible officer, all as public record.

## 2. Candidate sources (all free, public)

### 2.1 Government tender portals (Soley target markets)

| Market | Portal | Notes |
| --- | --- | --- |
| Kenya | tenders.go.ke (Tenders Portal), PPRA (ppra.go.ke) | National e-procurement; supplier registration lists public |
| South Africa | etenders.gov.za | National Treasury eTender portal, full award notices |
| Nigeria | publicprocurement.gov.ng (BPP) | Federal tenders + contractor registry |
| Ghana | ppa.gov.gh, ghanatenders.com (aggregator) | PPA publishes plans and awards |
| Zambia | zppra.org.zm | Public procurement authority notices |
| Tanzania | nest.go.tz (NeST) | National e-procurement system |
| Rwanda | umucyo.gov.rw | e-procurement with published awards |
| DRC | marchespublics.gouv.cd | Growing portal, French language |
| Pan-African | African Development Bank procurement notices, UNGM.org | UN Global Marketplace lists vendor registrations + awards |

### 2.2 Supplier / vendor registration portals

Many large African buyers (mining houses, cement producers, telcos, banks)
run public supplier-registration pages (e.g. the Exxaro vendor-services
mailbox and the PPC / EAPCC / Managem supplier channels we already found).
These pages:

- confirm the company **formally buys** the categories we sell,
- often name category-specific procurement contacts,
- are stable URLs — cheap to monitor for changes.

### 2.3 Contract award announcements

Award notices (who won, what, value, buyer) are public in most portals above.
For Huanda (international wholesale): TED (ted.europa.eu) is free and
machine-readable (EU public buyers), plus national portals (e.g. UK
Contracts Finder, France BOAMP). Retail/private buyers are not covered by
tender law — for those, trade-fair exhibitor lists and import/trade
statistics (UN Comtrade, free tier) are the public equivalent.

### 2.4 Infrastructure & expansion announcements (buying signals)

- GDELT 2.0 Events API (free, no key) for expansion/construction/news
  signals on existing prospect companies — feeds the existing `signals`
  table directly.
- Company press pages + LinkedIn company posts (public pages only, polite
  fetch, robots-respecting) for "new plant / new store / new distribution
  centre" announcements.

### 2.5 Publicly listed purchasing contacts

Tender documents themselves frequently name the **procurement officer**,
their title, email and phone — the highest-quality free decision-maker data
available. Extraction target: tender document PDFs (already have pdf-fetch
capability patterns from polite-fetch + pypdf in tooling).

## 3. How it would fit the existing architecture

- **Provider router (PERMA §2):** each source above becomes a free-tier
  provider (`tender_portal_ke`, `etenders_za`, `ungm`, `gdelt_signals`, …)
  with the same eligibility, cooldown, budget and provider_attempts
  accounting as `team_page`. Zero new infrastructure.
- **Discovery pipeline:** tender portals double as **company discovery**
  providers (new buyers appear as tender issuers) — feeding the existing
  dedupe/identity pipeline with the portal notice as `sources` +
  `company_evidence` rows (traceable by design).
- **Signals table (Phase C):** expansion/award announcements map 1:1 onto
  `signals` with `signal_type` = `tender_issued` / `contract_awarded` /
  `expansion_announced`, company-linked, evidence-backed.
- **Contacts:** procurement officers extracted from tender documents go
  through the same `contacts` pipeline: `email_status='found'`,
  `review_status='pending'`, human approval, attribution rules from the
  current feature branch (a procurement officer's email domain will
  typically be the company domain — `same`).
- **Scoring:** a live tender in our category is the strongest `sourcing`
  and `signal` evidence available; scoring weights already configurable per
  brand (Phase B/C).

## 4. Constraints & risks

- **Robots.txt / terms:** each portal needs a polite-fetch policy entry;
  some (UNGM) require free API registration. All feasible at $0.
- **Rate limits:** government portals are slow and fragile; per-provider
  throttling and failure tolerance already exist in the router.
- **Language:** DRC (French), Ethiopia (Amharic/English), North/West Africa
  (French/Arabic) — extraction heuristics must be locale-aware.
- **PDF parsing quality:** tender officer extraction from scanned PDFs will
  have a meaningful failure rate; every extraction stays `pending` human
  review, so failures cost a glance, not a bad email.
- **Huanda fit is weaker:** private retail buyers don't tender; the module
  is primarily a **Soley/Africa-first** capability, with TED + trade-fair
  lists as the Huanda component.

## 5. Suggested implementation order (when approved)

1. `etenders.gov.za` + `tenders.go.ke` reader (JSON/HTML, no PDF) — company
   discovery + signals only, no contact extraction. (~2 days)
2. GDELT signal monitor for the existing 153 companies. (~1 day)
3. Supplier-registration page watcher for the ~20 largest existing
   prospects (change detection → signal). (~1 day)
4. Tender-document PDF contact extraction (procurement officers). (~2 days)
5. Huanda component: TED API + two trade-fair exhibitor lists. (~1–2 days)

All steps free-tier, all through the existing provider router, all
evidence-backed, all human-approval-gated. Estimated total: ~7 days.

## 6. What this proposal deliberately excludes

- No email sending (not authorized).
- No paid data providers (Hunter/Apollo remain evaluated-but-disabled).
- No scraping of LinkedIn profiles or any source prohibiting automated
  access.
