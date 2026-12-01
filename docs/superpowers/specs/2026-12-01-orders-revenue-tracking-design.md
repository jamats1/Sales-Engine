# Orders / Revenue Tracking — Design

**Date:** 2026-12-01
**Repo:** ai-sales (`Sales-Engine`), code under `app/`
**Status:** proposed, pending approval
**Source:** P0 item 2, `docs/roadmap/FINAL_PRODUCT_IMPLEMENTATION_ROADMAP.md`

## Intent and why

The platform can score a prospect, run a campaign, hold a conversation, and
track an opportunity all the way to a "won" stage — but nothing records that
a sale actually happened, for how much, or when. Every other module
(discovery, scoring, campaigns, AI inbox, BI) ultimately exists to produce a
sale, and today the system cannot say whether one occurred. This closes that
gap with the smallest table that makes it true.

## Goals

- Marking an opportunity "Won" creates a real, permanent record: value,
  currency, and when it closed.
- If an accepted quotation already exists for the opportunity, its amount
  pre-fills the order value (still editable) so nobody has to retype a
  number that's already on file.
- Analytics can show total closed revenue per brand without a manual
  database query.

## Non-goals (not building this round)

- Multiple line items per order (one lump sum only — see `order_items` in
  the original master-plan doc; deferred).
- Payment status or fulfilment tracking (nothing upstream tracks shipping
  or payment yet, so there is nowhere for that status to plug in).
- Editing or deleting an order once created.
- Any change to how "Lost" is recorded — unchanged.
- Currency conversion — revenue is summed per-currency, not converted to one.
- Period-based revenue breakdown (e.g. "this month" vs. "this quarter") —
  ships as one all-time total per currency. The roadmap item's own wording
  says "by brand/period"; this design deliberately narrows that for Approach
  A. `closed_at` is still captured on every order specifically so period
  grouping can be added later with no schema change — just a new query and
  a UI filter, whenever actually needed.

## Anti-goals

- An order that doesn't require a positive value (defeats the point).
- Any path that lets an opportunity reach "won" without a value being
  captured at the same time.
- Breaking the existing generic stage-dropdown for every other transition.

## Constraints

- Follow the existing brand-isolation pattern exactly: brand-scoped table,
  composite foreign key to `commercial_opportunities (id, brand_id)`, RLS
  enabled, member-read-only / service-role-write-only — the same shape as
  `rfqs` and `quotations` in `supabase/migrations/0009_commercial_pipeline.sql`.
- Must be added to **both** database drivers (SQLite for tests, Supabase for
  production) behind the one `Repository` interface — known duplication
  debt (roadmap item 8), not fixed here, just followed.
- No change to "Lost" handling.
- No change to any other stage's behavior.

## Approach (decided by the user)

Single `orders` table, one row per won opportunity, no line items, no
payment/fulfilment tracking (roadmap's "Approach A"). Rejected alternative:
`orders` + `order_items` + status-history table, per the original
master-plan doc — deferred because nothing today tracks shipping or payment
status, so that extra detail would ship empty.

## Design

### 1. Database — new migration `0026_orders.sql`

```sql
create table if not exists orders (
  id uuid primary key default gen_random_uuid(),
  brand_id uuid not null references brands(id) on delete cascade,
  opportunity_id uuid not null,
  value numeric not null check (value > 0),
  currency text not null,
  notes text,
  closed_at timestamptz not null default now(),
  created_at timestamptz not null default now(),
  unique (opportunity_id),
  constraint orders_opportunity_same_brand
    foreign key (opportunity_id, brand_id)
    references commercial_opportunities (id, brand_id) on delete cascade
);
create index if not exists idx_orders_brand_closed on orders (brand_id, closed_at);

alter table orders enable row level security;
drop policy if exists orders_member_read on orders;
create policy orders_member_read on orders for select using (is_brand_member(brand_id));
drop policy if exists orders_no_direct_writes on orders;
create policy orders_no_direct_writes on orders for insert with check (false);
```

`unique (opportunity_id)` means one order per opportunity — re-closing an
already-won opportunity isn't supported this round (matches "editing an
order" being a non-goal).

### 2. Repository (`db/types.ts`, `sqlite.ts`, `supabase.ts`)

Add to the `Repository` interface and implement identically in both
drivers, following the shape of the existing `createOpportunity` /
`recordOpportunityEvent` methods:

- `createOrder(o: { brandId: string; opportunityId: string; value: number; currency: string; notes?: string | null }): Promise<Order>`
- `sumOrderValueByBrand(brandId: string): Promise<{ currency: string; total: number }[]>`
  — grouped by currency (a brand can close deals in more than one).

### 3. Service — `src/server/pipeline/opportunities.ts`

New function, modeled directly on the existing `transitionStage` /
`setEstimatedValue`:

```ts
export async function closeOpportunityWon(
  repo: Repository,
  brandId: string,
  opportunityId: string,
  value: number,
  currency: string,
  notes: string | null,
  actorId: string | null,
): Promise<{ opportunity: CommercialOpportunity; order: Order }>
```

- Throws `PipelineError` if `value <= 0`.
- Calls `repo.createOrder(...)` **first** — before the stage transition, not
  after. If an order row already exists for this opportunity (the unique
  constraint), treat that as success and continue rather than erroring —
  this makes the function safely retryable.
- Then calls the existing `transitionStage(repo, brandId, opportunityId, "won", actorId)`
  — reuses all existing event-logging, untouched.
- Returns both.

(Ordering note, resolving a gap the builder-check review surfaced: the
anti-goal above forbids an opportunity ever reaching "won" with no value
captured. Creating the order *first* means the only possible failure
ordering is "order exists, stage transition didn't happen yet" — never the
forbidden one — and retrying the same action resumes cleanly because order
creation is idempotent per opportunity. No database transaction is
introduced; this is just choosing the safer order for two calls that were
already sequential and non-transactional, consistent with every other
multi-step write in this file.)

### 4. Server action — `src/server/actions.ts`

New `closeOpportunityWonAction(formData)`, modeled on
`transitionOpportunityStageAction`: editor-role-gated (`requireEditor`),
validates `value` parses as a positive number, calls `closeOpportunityWon`,
writes an `insertAuditEvent` the same way the generic stage action does,
then `revalidatePath("/pipeline")` and `revalidatePath("/analytics")`.

Remove `"won"` from the `OPPORTUNITY_STAGES` list used by the generic
`transitionOpportunityStageAction` dropdown, so the UI can no longer flip an
opportunity to "won" with no value attached. `"lost"` and every other stage
keep using that generic action, unchanged.

### 5. UI — `pipeline/page.tsx`

For any opportunity not already won/lost, add a small second inline form
next to the existing stage dropdown: a "Mark Won" button that expands to a
value + currency input, plus an optional notes input (matches the
`notes?: string | null` already on `createOrder`/`closeOpportunityWon` —
the first design pass specified the field on the service but left it out
of the UI by mistake). Currency defaults to the opportunity's own
`currency` field when set.

Pre-fill rule, made explicit (the first pass didn't state what happens with
more than one accepted quotation, or a null amount): take the opportunity's
`accepted`-status quotations ordered newest-first (same ordering
`listQuotations` already uses), use the first one found, and pre-fill only
if its `total_amount` is non-null. Otherwise leave the value field blank
for manual entry. Always editable either way.

Submits to the new action.

### 6. Analytics — `analytics/page.tsx`

One new KPI card, "Revenue (closed won)", from
`repo.sumOrderValueByBrand(brand.id)` — one line per currency if more than
one is present. Marked `tracked: true`, consistent with how this page
already distinguishes real numbers from ones with no real data behind them.

## What's left to the builder

- Exact markup/styling of the small inline "Mark Won" form — follow the
  existing inline stage-dropdown form in the same file.
- Exact TypeScript shape of the new `Order` type in `db/types.ts` — follow
  the shape of the existing `Rfq` / `CommercialOpportunity` types already
  in that file.
- Test coverage, at minimum: `closeOpportunityWon` rejects a zero/negative
  value; it creates exactly one `orders` row and transitions the
  opportunity to `"won"` in one call; the Analytics page shows a nonzero
  revenue number once a real won opportunity exists in a test brand.

## Open question for the user

**Are there any opportunities already sitting at stage "won" today?**
Once this ships, the generic stage dropdown no longer offers "won" as an
option, and the new "Mark Won" button only appears for opportunities *not
already* at won/lost — so an opportunity that reached "won" before this
change ships would have no path, ever, to get an order record. You can
check this yourself right now: open the Pipeline page and look at the
"Won" counter in the stats row at the top. If it reads 0, there's nothing
to do and this design ships exactly as written. If it's more than 0, this
design needs a small addition (e.g. letting "Mark Won" also appear on an
already-won opportunity that has no order yet) before it's complete.

## Acceptance criteria (from the roadmap, plus one addition)

- Marking an opportunity "Won" creates an `orders` row with a value and
  timestamp.
- Analytics can sum closed revenue by brand without a manual query.
- (Added by this design) Marking "Won" without a positive value is
  rejected outright, not silently allowed through.
