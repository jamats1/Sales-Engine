# RFQ Engine Inspection — soleyb2b.com & huanda.shop

Date: 2026-11-09
Method: passive HTTP inspection only (homepage, sitemap.xml, robots.txt,
public quote/contact/how-it-works pages, one sample product page, public
login/sign-up pages). No authenticated access, no probing of private
endpoints, no changes to either site.

Per the Master Development Brief, neither RFQ engine is to be rebuilt or
modified. This document records what exists so the Sales Engine can
integrate around it.

---

## 1. soleyb2b.com (Soley B2B — China sourcing services)

### Platform evidence (verified)

- Next.js application: `robots.txt` disallows `/_next/static/` and
  `/_next/image/`.
- `robots.txt` additionally disallows these routes, which confirms they
  exist on the server:
  - `/api` — private API layer
  - `/admin` — internal admin area
  - `/app` — the client portal (RFQ + engagement tracking)
  - `/studio` — Sanity CMS studio (content backend)
  - `/factories` — internal supplier/factory database area
  - `/login` and `/sign-up` — authentication pages
- Authentication: `/sign-up` shows "Create your account — you will be
  redirected after verifying your email"; `/login` shows "Sign in to your
  account, or create one in the same flow". This is a magic-link /
  email-OTP style flow (exact auth provider unverified — Supabase Auth
  pattern, but not confirmed).
- Payments: Stripe invoicing ("Quotes are delivered as Stripe invoices").

### RFQ flow (verified from /how-it-works and /contact)

1. Buyer creates an account (`/sign-up`).
2. Buyer submits a sourcing request through a "structured intake form"
   inside the client portal (`/app`, auth-gated — not publicly
   inspectable). Required inputs per the public description: product
   specifications, target industry, quantity, budget range, risk
   tolerance.
3. Soley team reviews within 24 hours (acknowledgment SLA).
4. Itemized quote delivered within 48 hours as a Stripe invoice.
5. Execution, QC, documents tracked in the portal; "document package
   archived in your account".
6. Manual channel also published: operations@soleyb2b.com (service
   requests), billing@, office@.

### What the intake form's exact fields/endpoint are

Unknown. The form lives behind authentication in `/app`; it does not
appear in the sitemap, and no public form URL exists (`/request` and
`/quote` both return 404). Inspecting it requires a test account —
deferred until needed for integration work.

### Integration options (brief §2 order)

| # | Option | Feasibility | Notes |
|---|--------|-------------|-------|
| 1 | API / webhook | **No public API or webhook exists today** (verified). Because we own the site, a small server-to-server emitter could later be added to the existing `/api` RFQ handler to notify the Sales Engine when a request arrives. This is an additive hook, not a rebuild. | Requires a code change on the Soley site — owner decision, not assumed. |
| 2 | Database | Unknown. RFQ submissions are stored somewhere behind `/api` (Postgres-backed, given the stack, but unverified). If the Soley DB is reachable, a read-only view of new requests is possible. | Needs credential/schema info from the site owner. |
| 3 | Server-to-server events | Same mechanism as #1 implemented as a signed POST to a Sales Engine endpoint (`/api/integrations/rfq-events`) with a shared secret. | Preferred design if a hook is approved. |
| 4 | Deep-link / manual fallback | **Works today with zero changes to the site.** Outreach links carry UTM parameters to soleyb2b.com (`/sign-up` or `/contact`); RFQ arrivals are reconciled manually or by periodic export until a hook exists. | Default for Sprint 2. |

**Recommendation:** treat option 4 as the baseline integration and
propose option 1/3 (a single webhook emission line in the existing RFQ
API handler) to the site owner as a follow-up. Do not touch the RFQ
engine itself.

---

## 2. huanda.shop (Huanda — wholesale / OEM-ODM product catalog)

### Platform evidence (verified)

- Next.js + Sanity: `robots.txt` disallows `/studio`, `/api`, `/admin`.
- **Not WooCommerce/WordPress**: `/wp-json/` returns 404; the
  WooCommerce-like UI (Quote List, "+ Compare", MOQ labels) is custom.
- No `/_next/` entries in robots.txt but sitemap/robots structure and
  `/studio` indicate the same Next.js + Sanity stack as soleyb2b.com
  (same builder, unverified whether the same codebase).

### RFQ flow (verified from /request-quote, /how-it-works, product pages)

The RFQ engine is **public** (no account required) — a key difference
from Soley:

1. Buyer browses catalog (~150+ products across kitchen/bathroom/
   bedroom-closet/no-drill/foldable storage + 8 collections).
2. Per-product actions (verified on a live product page): quantity
   stepper, **"Add to Quote"**, **"Request Bulk Pricing"**,
   **"Ask on WhatsApp"**, "+ Compare". Products accumulate in a
   client-side **Quote List** at `/quote-list/` (page renders
   "Loading…" server-side — cart state is browser-local).
3. Buyer submits the multi-step RFQ form at `/request-quote`:

   | Step | Fields (verified) |
   |------|-------------------|
   | 1. Product | selected catalog products, target price (optional), product description / sourcing list (optional), file attachments JPG/PNG/PDF/XLS/XLSX/DOC/DOCX up to 10 MB each |
   | 2. Customization | private label, custom packaging, custom color, custom size/material, FBA preparation, standard export packaging (checkboxes) |
   | 3. Destination | destination country (required), city/port, target delivery date, target market / sales channel, preferred incoterm |
   | 4. Contact | name (required), company, email (required), WhatsApp/phone, free-text notes, privacy consent (required) |

4. Ningbo team responds "normally within 24 hours on business days"
   with a written quotation covering product/specs, MOQ, production
   time, packaging, freight options, payment terms.
5. Manual channels: amber@huanda.shop, WhatsApp.

### Form submission endpoint

Unknown (client-rendered form; the POST target lives behind `/api`,
which is disallowed to crawlers and was not probed). Where submissions
are stored — Sanity, a Postgres table, or email-only — is unverified.

### Integration options (brief §2 order)

| # | Option | Feasibility | Notes |
|---|--------|-------------|-------|
| 1 | API / webhook | **No public API or webhook exists today** (verified). As with Soley, we own the site, so a hook in the existing form-handler under `/api` could emit an event to the Sales Engine. | Additive change, owner decision. |
| 2 | Database | Unknown storage; needs schema/credentials from the site owner. | Unverified. |
| 3 | Server-to-server events | Same signed-POST design as Soley (`/api/integrations/rfq-events`). The public, no-account form makes attribution easier: a `utm_source`/`ref` field could be carried through the form into the event payload. | Preferred design if a hook is approved. |
| 4 | Deep-link / manual fallback | **Works today.** Outreach emails link directly to `/request-quote` or to a specific product page with UTM parameters; quote arrivals reconciled manually. | Default for Sprint 2. |

**Recommendation:** baseline = option 4 (UTM-tagged deep links to
`/request-quote` or product pages — the form is public, so no sign-up
friction). Propose the same webhook hook as Soley for later.

---

## 3. Comparison and implications for the Sales Engine

| Aspect | soleyb2b.com | huanda.shop |
|--------|--------------|-------------|
| Stack | Next.js + Sanity + Stripe | Next.js + Sanity |
| RFQ access | Account-gated (`/app` portal) | Public multi-step form (`/request-quote`) |
| RFQ payload | sourcing brief (specs, qty, budget) | products + customization + destination + contact |
| Response SLA | 24h ack / 48h quote | ~24h quote |
| Payment | Stripe invoice | per-quote terms |
| Public API/webhook | none | none |
| Attribution hook today | UTM links only | UTM links (form is public — lower friction) |

Implications for Sprint 2+ design:

1. The Sales Engine should expose one shared inbound endpoint
   `/api/integrations/rfq-events` (brand-scoped, shared-secret auth,
   idempotent on an external event id) so that **either** site can later
   push RFQ events without the engine knowing site internals.
2. Until such a hook exists, conversion tracking is UTM-based and manual;
   the `rfq_events` table (see GAP_ANALYSIS.md) must therefore allow
   `source: manual | utm | webhook` and nullable external ids.
3. Huanda RFQs carry structured product/customization/destination data —
   if the webhook is ever enabled, those fields map naturally onto a
   prospect record. Soley RFQs are free-form sourcing briefs behind
   login; mapping would rely on email address matching.
4. Neither site should be scraped or load-tested by the Sales Engine;
   robots.txt disallows `/api` for crawlers and we honour that.

## 4. Explicitly unverified (not assumed anywhere in code or docs)

- Exact intake-form fields and POST endpoint on soleyb2b.com (auth-gated).
- Exact POST endpoint and storage backend of the huanda.shop quote form.
- Auth provider used by soleyb2b.com (magic-link style observed).
- Whether the two sites share a codebase or database.
- Existence of any outbound webhook capability on either site.
- `/admin`, `/app`, `/factories`, `/studio` contents (not accessed).
