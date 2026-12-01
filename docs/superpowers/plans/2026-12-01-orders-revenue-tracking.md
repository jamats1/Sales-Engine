# Orders / Revenue Tracking Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Let a user mark a commercial opportunity "Won" with a real dollar value, record it as a permanent `orders` row, and show total closed revenue per brand on the Analytics page.

**Architecture:** One new brand-scoped `orders` table (Postgres migration + a hand-mirrored SQLite migration, following the existing dual-driver pattern), three new `Repository` methods behind the existing interface, one new pipeline-service function that creates the order *before* flipping the opportunity's stage to `"won"` (so a mid-failure can never leave an opportunity won with no value recorded), a new server action, and small additions to two existing pages.

**Tech Stack:** Next.js 15 / React 19 Server Components + Server Actions, TypeScript, Supabase Postgres (prod) / better-sqlite3-style `node:sqlite` (tests), Vitest.

**Spec:** `docs/superpowers/specs/2026-12-01-orders-revenue-tracking-design.md`

## Global Constraints

- Brand isolation: `orders` is brand-scoped with a composite foreign key to `commercial_opportunities (id, brand_id)` — the same shape as `rfqs`/`quotations` in `supabase/migrations/0009_commercial_pipeline.sql`. Never query or write `orders` without a `brand_id` filter.
- RLS: members can only `select`; all writes go through the service role (no direct insert/update/delete policies), matching every other table in migration 0009.
- One order per opportunity: `UNIQUE (opportunity_id)` at the database level. No editing or deleting an order once created — not built this round.
- No line items, no payment/fulfilment status, no currency conversion — one lump `value` + `currency` per order.
- Every `Repository` addition is implemented identically in **both** `src/server/db/sqlite.ts` and `src/server/db/supabase.ts` (known duplication debt, not fixed here — just followed).
- Order creation happens **before** the stage transition to `"won"`, and is idempotent per opportunity (calling it twice must not create a second order or change the first one's recorded value).
- `"lost"` is completely unchanged by this work.
- A real Supabase migration apply (`supabase/migrations/0026_orders.sql` against the production database) is a manual/deploy-time step — no task here assumes it happens automatically in dev; dev/test always runs against the SQLite mirror.

## Review Focus

- **Cross-brand opportunity id.** Calling the new service function with brand A's id but brand B's opportunity id must fail with "not found," never read or write across the brand boundary — this is the codebase's primary security invariant and the single most important thing to not get wrong here.
- **Resubmission with a different value.** Marking the same opportunity "Won" a second time (double-click, retry after a dropped connection) must not silently change the already-recorded order value — the whole point of this feature is an honest, stable revenue record.
- **Non-numeric / NaN / Infinity value.** A value that isn't a real finite positive number (empty string parsed as `NaN`, a huge or infinite number) must be rejected the same way a negative number is, not coerced into something that silently passes the `<= 0` check.
- **Quotation pre-fill with nothing usable.** An opportunity whose only quotations are `draft`/`rejected`, or whose `accepted` quotation has a `null` amount, must leave the pre-fill value blank — never silently pre-fill `0` or crash.
- **Cross-brand revenue bleed in the Analytics sum.** `sumOrderValueByBrand` is a `GROUP BY` aggregate query — the classic place a `WHERE brand_id = ...` gets forgotten. A second brand's orders must never appear in the first brand's total.

---

## File Structure

- Create: `supabase/migrations/0026_orders.sql` — the real production table.
- Modify: `app/src/server/db/migrations-sqlite.ts` — hand-mirrored SQLite version of the same table, appended to `SQLITE_MIGRATIONS`.
- Modify: `app/src/server/db/types.ts` — `Order`/`NewOrder` types, three new `Repository` method signatures.
- Modify: `app/src/server/db/sqlite.ts` — `createOrder`, `getOrderByOpportunity`, `sumOrderValueByBrand`, `orderFromRow`.
- Modify: `app/src/server/db/supabase.ts` — same three methods + `orderFromRow`.
- Modify: `app/src/server/pipeline/opportunities.ts` — `closeOpportunityWon`, `pickQuotationForPrefill`.
- Modify: `app/src/server/actions.ts` — `closeOpportunityWonAction`; remove `"won"` from `OPPORTUNITY_STAGES`.
- Modify: `app/src/app/(app)/pipeline/page.tsx` — "Mark Won" inline form.
- Modify: `app/src/app/(app)/analytics/page.tsx` — "Revenue (closed won)" KPI card.
- Test: `app/tests/integration/pipeline.test.ts` — extended with new `describe` blocks (existing file already seeds `soley`/`huanda` brands and a `routeARequirement`/`routeBRequirement` fixture pair, reused here).

---

### Task 1: Database schema — `orders` table (Postgres + SQLite mirror)

**Files:**
- Create: `supabase/migrations/0026_orders.sql`
- Modify: `app/src/server/db/migrations-sqlite.ts` (append to `SQLITE_MIGRATIONS`, after the `"0022_quality_validations"` entry)
- Test: `app/tests/integration/pipeline.test.ts` (new `describe("orders schema", ...)` block, using the existing `rawDb()` helper already in that file)

**Interfaces:**
- Produces: a table `orders(id, brand_id, opportunity_id, value, currency, notes, closed_at, created_at)` with `UNIQUE (opportunity_id)` and `value > 0` enforced at the database level, in both drivers.

- [ ] **Step 1: Write the Postgres migration**

`supabase/migrations/0026_orders.sql`, following the exact shape already used for `rfqs`/`quotations` in `0009_commercial_pipeline.sql`:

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

- [ ] **Step 2: Append the SQLite mirror**

In `app/src/server/db/migrations-sqlite.ts`, add a new entry to the `SQLITE_MIGRATIONS` array (after `"0022_quality_validations"`), following the exact style of the `"0009_commercial_pipeline"` entry (TEXT ids, `${TS_DEFAULT}` for timestamps, `REAL` for the numeric value, composite `FOREIGN KEY (opportunity_id, brand_id) REFERENCES commercial_opportunities (id, brand_id)`):

```ts
{
  version: "0026_orders",
  sql: `
CREATE TABLE IF NOT EXISTS orders (
  id TEXT PRIMARY KEY,
  brand_id TEXT NOT NULL REFERENCES brands(id) ON DELETE CASCADE,
  opportunity_id TEXT NOT NULL,
  value REAL NOT NULL CHECK (value > 0),
  currency TEXT NOT NULL,
  notes TEXT,
  closed_at TEXT NOT NULL DEFAULT ${TS_DEFAULT},
  created_at TEXT NOT NULL DEFAULT ${TS_DEFAULT},
  UNIQUE (opportunity_id),
  CONSTRAINT orders_opportunity_same_brand
    FOREIGN KEY (opportunity_id, brand_id)
    REFERENCES commercial_opportunities (id, brand_id) ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS idx_orders_brand_closed ON orders (brand_id, closed_at);
`,
},
```

- [ ] **Step 3: Write the failing schema test**

In `app/tests/integration/pipeline.test.ts`, add (reusing the file's existing `rawDb()` helper and `routeARequirement`/`soley` fixtures — create one opportunity via `createOpportunityForRequirement` inside the test if the block needs its own):

```ts
describe("orders schema", () => {
  it("rejects a non-positive value", async () => {
    const { opportunity } = await createOpportunityForRequirement(repo, soley, routeARequirement);
    expect(() => rawDb().prepare(
      `INSERT INTO orders (id, brand_id, opportunity_id, value, currency) VALUES (?, ?, ?, 0, 'USD')`,
    ).run("test-order-1", soley.id, opportunity.id)).toThrow();
  });

  it("rejects a second order for the same opportunity", async () => {
    const { opportunity } = await createOpportunityForRequirement(repo, soley, routeARequirement);
    rawDb().prepare(
      `INSERT INTO orders (id, brand_id, opportunity_id, value, currency) VALUES (?, ?, ?, 100, 'USD')`,
    ).run("test-order-2", soley.id, opportunity.id);
    expect(() => rawDb().prepare(
      `INSERT INTO orders (id, brand_id, opportunity_id, value, currency) VALUES (?, ?, ?, 200, 'USD')`,
    ).run("test-order-3", soley.id, opportunity.id)).toThrow();
  });
});
```

- [ ] **Step 4: Run test to verify it fails**

Run: `npm test -- tests/integration/pipeline.test.ts`
Expected: FAIL — `no such table: orders`.

- [ ] **Step 5: Run test to verify it passes**

Run: `npm test -- tests/integration/pipeline.test.ts`
Expected: PASS (the migration is applied automatically when `SqliteRepository` is constructed in `beforeAll`).

- [ ] **Step 6: Commit**

```bash
git add supabase/migrations/0026_orders.sql app/src/server/db/migrations-sqlite.ts app/tests/integration/pipeline.test.ts
git commit -m "feat(db): add orders table (brand-scoped, one per opportunity)"
```

---

### Task 2: Repository layer — `createOrder`, `getOrderByOpportunity`, `sumOrderValueByBrand`

**Files:**
- Modify: `app/src/server/db/types.ts` — add `Order`/`NewOrder` types near `Quotation`/`NewQuotation` (around line 1457); add three method signatures to the `Repository` interface in the "Stage 3b" block (around line 905, after `updateQuotationStatus`).
- Modify: `app/src/server/db/sqlite.ts` — implementations after `updateQuotationStatus` (~line 1929); `orderFromRow` helper near `quotationFromRow` (~line 2407).
- Modify: `app/src/server/db/supabase.ts` — implementations after `updateQuotationStatus` (~line 1977); `orderFromRow` helper near `quotationFromRow` (~line 2337).
- Test: `app/tests/integration/pipeline.test.ts`

**Interfaces:**
- Consumes: `CommercialOpportunity`, `Brand` types; `createOpportunityForRequirement` (existing) for test fixtures.
- Produces (for Task 3):
  - `createOrder(o: NewOrder): Promise<Order>`
  - `getOrderByOpportunity(brandId: string, opportunityId: string): Promise<Order | null>`
  - `sumOrderValueByBrand(brandId: string): Promise<{ currency: string; total: number }[]>`

- [ ] **Step 1: Add the types**

In `app/src/server/db/types.ts`, following the exact shape of `Quotation`/`NewQuotation`:

```ts
export interface Order {
  id: string;
  brandId: string;
  opportunityId: string;
  value: number;
  currency: string;
  notes: string | null;
  closedAt: string;
  createdAt: string;
}
export type NewOrder = Omit<Order, "id" | "createdAt" | "closedAt"> & { closedAt?: string };
```

Add to the `Repository` interface, right after `updateQuotationStatus(...)`:

```ts
createOrder(o: NewOrder): Promise<Order>;
getOrderByOpportunity(brandId: string, opportunityId: string): Promise<Order | null>;
sumOrderValueByBrand(brandId: string): Promise<{ currency: string; total: number }[]>;
```

- [ ] **Step 2: Write the failing repository tests**

In `app/tests/integration/pipeline.test.ts`:

```ts
describe("orders repository", () => {
  it("creates and fetches an order by opportunity", async () => {
    const { opportunity } = await createOpportunityForRequirement(repo, soley, routeARequirement);
    const order = await repo.createOrder({
      brandId: soley.id, opportunityId: opportunity.id,
      value: 1500, currency: "USD", notes: "first sale",
    });
    expect(order.value).toBe(1500);
    const fetched = await repo.getOrderByOpportunity(soley.id, opportunity.id);
    expect(fetched?.id).toBe(order.id);
  });

  it("returns null when no order exists for the opportunity", async () => {
    const { opportunity } = await createOpportunityForRequirement(repo, soley, routeBRequirement);
    expect(await repo.getOrderByOpportunity(soley.id, opportunity.id)).toBeNull();
  });

  it("sums order value per currency, scoped to the brand", async () => {
    const { opportunity: soleyOpp } = await createOpportunityForRequirement(repo, soley, routeARequirement);
    const { opportunity: huandaOpp } = await createOpportunityForRequirement(repo, huanda, routeBRequirement);
    await repo.createOrder({ brandId: soley.id, opportunityId: soleyOpp.id, value: 1000, currency: "USD", notes: null });
    await repo.createOrder({ brandId: huanda.id, opportunityId: huandaOpp.id, value: 99999, currency: "ZAR", notes: null });
    const soleyTotals = await repo.sumOrderValueByBrand(soley.id);
    expect(soleyTotals).toEqual([{ currency: "USD", total: 1000 }]);
  });
});
```

(Uses `routeARequirement`/`routeBRequirement` — the existing fixtures already created once in this file's `beforeAll` — so each `createOpportunityForRequirement` call here returns the *same* dedup'd opportunity across tests in this block; that's fine, the assertions don't depend on a fresh one.)

- [ ] **Step 3: Run tests to verify they fail**

Run: `npm test -- tests/integration/pipeline.test.ts`
Expected: FAIL — `repo.createOrder is not a function`.

- [ ] **Step 4: Implement in `sqlite.ts`**

After `updateQuotationStatus`, following the exact pattern of `createQuotation`/`listQuotations`:

```ts
async createOrder(o: NewOrder) {
  const id = uuid();
  this.q(
    `INSERT INTO orders (id, brand_id, opportunity_id, value, currency, notes, closed_at)
     VALUES (?, ?, ?, ?, ?, ?, ?)`,
  ).run(id, o.brandId, o.opportunityId, o.value, o.currency, o.notes, o.closedAt ?? now());
  return orderFromRow(this.q("SELECT * FROM orders WHERE id = ?").get(id));
}

async getOrderByOpportunity(brandId: string, opportunityId: string) {
  const row = this.q(
    "SELECT * FROM orders WHERE brand_id = ? AND opportunity_id = ?",
  ).get(brandId, opportunityId) as any;
  return row ? orderFromRow(row) : null;
}

async sumOrderValueByBrand(brandId: string) {
  const rows = this.q(
    "SELECT currency, SUM(value) AS total FROM orders WHERE brand_id = ? GROUP BY currency",
  ).all(brandId) as any[];
  return rows.map((r) => ({ currency: r.currency as string, total: r.total as number }));
}
```

And, near `quotationFromRow`:

```ts
function orderFromRow(r: any): Order {
  return {
    id: r.id, brandId: r.brand_id, opportunityId: r.opportunity_id,
    value: r.value, currency: r.currency, notes: r.notes ?? null,
    closedAt: r.closed_at, createdAt: r.created_at,
  };
}
```

- [ ] **Step 5: Implement in `supabase.ts`**

Following the exact pattern of `createQuotation`/`listQuotations`:

```ts
async createOrder(o: NewOrder) {
  const row = this.must(await this.sb.from("orders").insert({
    brand_id: o.brandId, opportunity_id: o.opportunityId,
    value: o.value, currency: o.currency, notes: o.notes,
    closed_at: o.closedAt ?? new Date().toISOString(),
  }).select("*").single());
  return orderFromRow(row);
}

async getOrderByOpportunity(brandId: string, opportunityId: string) {
  const { data } = await this.sb.from("orders").select("*")
    .eq("brand_id", brandId).eq("opportunity_id", opportunityId).maybeSingle();
  return data ? orderFromRow(data) : null;
}

async sumOrderValueByBrand(brandId: string) {
  const rows = this.must(await this.sb.from("orders").select("currency, value").eq("brand_id", brandId));
  const byCurrency = new Map<string, number>();
  for (const r of rows as { currency: string; value: number }[]) {
    byCurrency.set(r.currency, (byCurrency.get(r.currency) ?? 0) + r.value);
  }
  return [...byCurrency.entries()].map(([currency, total]) => ({ currency, total }));
}
```

(`sumOrderValueByBrand` sums in JS rather than a Postgres `GROUP BY` RPC because every other aggregate read in this repository — e.g. the email-stats methods — follows the same "fetch rows, reduce in JS" shape; no new query pattern is introduced. Confirm `this.sb`/`this.must` match the surrounding methods exactly — copy, don't reinvent.)

Add `orderFromRow` near `quotationFromRow` in this file, identical body to the SQLite one above (same field names on both sides).

- [ ] **Step 6: Run tests to verify they pass**

Run: `npm test -- tests/integration/pipeline.test.ts`
Expected: PASS.

- [ ] **Step 7: Commit**

```bash
git add app/src/server/db/types.ts app/src/server/db/sqlite.ts app/src/server/db/supabase.ts app/tests/integration/pipeline.test.ts
git commit -m "feat(db): add createOrder/getOrderByOpportunity/sumOrderValueByBrand to both drivers"
```

---

### Task 3: Service layer — `closeOpportunityWon`, `pickQuotationForPrefill`

**Files:**
- Modify: `app/src/server/pipeline/opportunities.ts`
- Test: `app/tests/integration/pipeline.test.ts`

**Interfaces:**
- Consumes: `repo.createOrder`, `repo.getOrderByOpportunity` (Task 2); existing `transitionStage`, `PipelineError`, `Repository`, `Order`, `Quotation` types.
- Produces (for Task 4):
  - `closeOpportunityWon(repo: Repository, brandId: string, opportunityId: string, value: number, currency: string, notes: string | null, actorId: string | null): Promise<{ opportunity: CommercialOpportunity; order: Order }>` — throws `PipelineError` on `!Number.isFinite(value) || value <= 0`, on a missing/cross-brand opportunity, or on an empty `currency`.
  - `pickQuotationForPrefill(quotations: Quotation[]): Quotation | null` — a pure function (for Task 5): given a list already ordered newest-first (as `listQuotations` returns), returns the first `status === "accepted"` entry whose `totalAmount` is not `null`, or `null` if none qualifies.

- [ ] **Step 1: Write the failing tests**

In `app/tests/integration/pipeline.test.ts`, import `closeOpportunityWon, pickQuotationForPrefill` alongside the existing imports from `@/server/pipeline/opportunities`:

```ts
describe("closeOpportunityWon", () => {
  it("rejects a non-positive or non-finite value", async () => {
    const { opportunity } = await createOpportunityForRequirement(repo, soley, routeARequirement);
    await expect(closeOpportunityWon(repo, soley.id, opportunity.id, 0, "USD", null, null))
      .rejects.toThrow(PipelineError);
    await expect(closeOpportunityWon(repo, soley.id, opportunity.id, Number.NaN, "USD", null, null))
      .rejects.toThrow(PipelineError);
    await expect(closeOpportunityWon(repo, soley.id, opportunity.id, Number.POSITIVE_INFINITY, "USD", null, null))
      .rejects.toThrow(PipelineError);
  });

  it("creates exactly one order and transitions the opportunity to won", async () => {
    const { opportunity } = await createOpportunityForRequirement(repo, soley, routeARequirement);
    const { opportunity: updated, order } = await closeOpportunityWon(repo, soley.id, opportunity.id, 2500, "USD", "closed via phone", null);
    expect(updated.stage).toBe("won");
    expect(order.value).toBe(2500);
    expect(await repo.getOrderByOpportunity(soley.id, opportunity.id)).not.toBeNull();
  });

  it("rejects a cross-brand opportunity id", async () => {
    const { opportunity } = await createOpportunityForRequirement(repo, soley, routeARequirement);
    await expect(closeOpportunityWon(repo, huanda.id, opportunity.id, 1000, "USD", null, null))
      .rejects.toThrow(PipelineError);
  });

  it("is idempotent: a second call with a different value keeps the first order's value", async () => {
    const { opportunity } = await createOpportunityForRequirement(repo, soley, routeBRequirement);
    const first = await closeOpportunityWon(repo, soley.id, opportunity.id, 500, "USD", null, null);
    const second = await closeOpportunityWon(repo, soley.id, opportunity.id, 9999, "USD", null, null);
    expect(second.order.id).toBe(first.order.id);
    expect(second.order.value).toBe(500);
  });
});

describe("pickQuotationForPrefill", () => {
  const base = { id: "q", opportunityId: "o", rfqId: null, brandId: "b", items: {}, currency: "USD", submittedAt: null, notes: null, createdAt: "", updatedAt: "" };
  it("returns null when there are no quotations", () => {
    expect(pickQuotationForPrefill([])).toBeNull();
  });
  it("returns null when the only accepted quotation has a null amount", () => {
    expect(pickQuotationForPrefill([{ ...base, totalAmount: null, status: "accepted" }])).toBeNull();
  });
  it("skips draft/rejected and returns the accepted one with a usable amount", () => {
    const draft = { ...base, id: "q1", totalAmount: 100, status: "draft" as const };
    const accepted = { ...base, id: "q2", totalAmount: 200, status: "accepted" as const };
    expect(pickQuotationForPrefill([draft, accepted])?.id).toBe("q2");
  });
});
```

- [ ] **Step 2: Run tests to verify they fail**

Run: `npm test -- tests/integration/pipeline.test.ts`
Expected: FAIL — `closeOpportunityWon is not a function`.

- [ ] **Step 3: Implement `closeOpportunityWon` and `pickQuotationForPrefill`**

In `app/src/server/pipeline/opportunities.ts`, after `setPrimaryContact` (or any point after `transitionStage` is defined):

```ts
/** Marks an opportunity won with a real recorded order value. Creates the
 *  order BEFORE flipping the stage — the only safe ordering, since a
 *  mid-failure must never leave an opportunity "won" with no value
 *  captured. Idempotent per opportunity: a repeat call reuses the
 *  existing order rather than creating a second one or changing its value. */
export async function closeOpportunityWon(
  repo: Repository,
  brandId: string,
  opportunityId: string,
  value: number,
  currency: string,
  notes: string | null,
  actorId: string | null,
): Promise<{ opportunity: CommercialOpportunity; order: Order }> {
  if (!Number.isFinite(value) || value <= 0) {
    throw new PipelineError("order value must be a finite number greater than zero");
  }
  if (!currency) throw new PipelineError("currency is required");
  const current = await repo.getOpportunity(brandId, opportunityId);
  if (!current) throw new PipelineError("opportunity not found");
  let order = await repo.getOrderByOpportunity(brandId, opportunityId);
  if (!order) {
    order = await repo.createOrder({ brandId, opportunityId, value, currency, notes });
  }
  const opportunity = await transitionStage(repo, brandId, opportunityId, "won", actorId);
  return { opportunity, order };
}

/** Pure selection rule for pre-filling the "Mark Won" value from an
 *  existing quotation: newest accepted quotation with a usable amount,
 *  or null if none qualifies. `quotations` must already be ordered
 *  newest-first (as `listQuotations` returns it). */
export function pickQuotationForPrefill(quotations: Quotation[]): Quotation | null {
  return quotations.find((q) => q.status === "accepted" && q.totalAmount !== null) ?? null;
}
```

Add `Order`, `Quotation` to the existing `import type { ... } from "@/server/db/types"` line at the top of the file.

- [ ] **Step 4: Run tests to verify they pass**

Run: `npm test -- tests/integration/pipeline.test.ts`
Expected: PASS.

- [ ] **Step 5: Run the full unit+integration suite**

Run: `npm test`
Expected: all existing tests still PASS (no regressions in the rest of the pipeline module).

- [ ] **Step 6: Commit**

```bash
git add app/src/server/pipeline/opportunities.ts app/tests/integration/pipeline.test.ts
git commit -m "feat(pipeline): add closeOpportunityWon and pickQuotationForPrefill"
```

---

### Task 4: Server action — `closeOpportunityWonAction`

**Files:**
- Modify: `app/src/server/actions.ts`

**Interfaces:**
- Consumes: `closeOpportunityWon` (Task 3); existing `requireActionContext`, `requireEditor`, `getRepository`, `revalidatePath`.
- Produces (for Task 5): `closeOpportunityWonAction(formData: FormData): Promise<void>` — reads `opportunityId`, `value`, `currency`, `notes` from `formData`.

No automated test for this task — this codebase has no test harness for server actions in `actions.ts` (none of the existing ones, including `transitionOpportunityStageAction`, are imported by any test file); it is covered by Task 3's tests underneath it and by the manual browser check in Task 6.

- [ ] **Step 1: Remove `"won"` from the generic stage-transition allowlist**

In `app/src/server/actions.ts`, in the `OPPORTUNITY_STAGES` array (~line 787), remove `"won"` from the list (keep `"lost"` and everything else). This makes `transitionOpportunityStageAction` reject `"won"` outright, so the only path to that stage is the new action below.

- [ ] **Step 2: Implement `closeOpportunityWonAction`**

Add right after `transitionOpportunityStageAction`, following its exact structure:

```ts
export async function closeOpportunityWonAction(formData: FormData) {
  const ctx = await requireActionContext();
  const deny = requireEditor(ctx);
  if (deny) throw new Error(deny.error);
  const opportunityId = String(formData.get("opportunityId") ?? "");
  const value = Number(formData.get("value"));
  const currency = String(formData.get("currency") ?? "").trim();
  const notesRaw = String(formData.get("notes") ?? "").trim();
  const repo = getRepository();
  const { closeOpportunityWon } = await import("@/server/pipeline/opportunities");
  const { opportunity } = await closeOpportunityWon(
    repo, ctx.brand.id, opportunityId, value, currency, notesRaw || null, ctx.user.id,
  );
  await repo.insertAuditEvent({
    actorId: ctx.user.id, brandId: ctx.brand.id, entity: "commercial_opportunity",
    entityId: opportunity.id, action: "stage:won", metadata: { value, currency },
  });
  revalidatePath("/pipeline");
  revalidatePath("/analytics");
}
```

(`closeOpportunityWon` itself rejects a non-finite/non-positive `value` or an empty `currency` with a `PipelineError`, which propagates as a thrown error from this action exactly like every other action in this file — no separate validation needed here.)

- [ ] **Step 3: Type-check**

Run: `npm run build` (or `npx tsc --noEmit` if faster) to confirm no type errors.
Expected: no new errors.

- [ ] **Step 4: Commit**

```bash
git add app/src/server/actions.ts
git commit -m "feat(actions): add closeOpportunityWonAction, remove won from generic stage action"
```

---

### Task 5: UI — "Mark Won" form (Pipeline) + Revenue KPI (Analytics)

**Files:**
- Modify: `app/src/app/(app)/pipeline/page.tsx`
- Modify: `app/src/app/(app)/analytics/page.tsx`

**Interfaces:**
- Consumes: `closeOpportunityWonAction` (Task 4), `pickQuotationForPrefill` (Task 3), `repo.listQuotations` (existing), `repo.sumOrderValueByBrand` (Task 2).

No automated test for this task (no component-test harness exists in this repo for either page) — verified manually in Task 6.

- [ ] **Step 1: Exclude `"won"` from the per-row generic "Move to" dropdown**

In `pipeline/page.tsx`, the line building the dropdown options (currently `STAGES.filter((s) => s !== o.stage)`) becomes `STAGES.filter((s) => s !== o.stage && s !== "won")`. The top-of-page stage **filter** dropdown (the one driven by `sp.stage`) is untouched — "won" must remain choosable there so users can still view won opportunities.

- [ ] **Step 2: Fetch quotations and compute pre-fill values for non-terminal opportunities**

Alongside the existing `Promise.all([...])` that loads `filtered`/`all`/`companies`, add (only for rows that will show the new form):

```ts
import { pickQuotationForPrefill } from "@/server/pipeline/opportunities";
import { closeOpportunityWonAction } from "@/server/actions";
// ...
const activeOpportunities = filtered.items.filter((o) => !["won", "lost"].includes(o.stage));
const prefillByOpportunity = new Map(
  await Promise.all(activeOpportunities.map(async (o) => {
    const quotes = await repo.listQuotations(ctx.brand.id, o.id);
    return [o.id, pickQuotationForPrefill(quotes)] as const;
  })),
);
```

- [ ] **Step 3: Add the `markWonAction` wrapper and the inline form**

Alongside the existing `stageAction` local server-action wrapper:

```tsx
async function markWonAction(opportunityId: string, formData: FormData) {
  "use server";
  const fd = new FormData();
  fd.set("opportunityId", opportunityId);
  fd.set("value", String(formData.get("value") ?? ""));
  fd.set("currency", String(formData.get("currency") ?? ""));
  fd.set("notes", String(formData.get("notes") ?? ""));
  await closeOpportunityWonAction(fd);
}
```

In the table row's action cell, next to the existing "Move" form, when `!["won", "lost"].includes(o.stage)`, add a second small inline `<form action={markWonAction.bind(null, o.id)}>` with three inputs — `value` (number, `required`, `min="0.01"`, `step="0.01"`, `defaultValue` from `prefillByOpportunity.get(o.id)?.totalAmount ?? undefined`), `currency` (text, `defaultValue` from `prefillByOpportunity.get(o.id)?.currency ?? o.currency ?? ""`), `notes` (text, optional, no default) — and a submit `<Button>` labeled "Mark Won". Match the existing "Move" form's sizing/classes (`h-7`, `text-[11px]`, `rounded-md border border-input bg-background`) so the two forms sit visually consistent.

- [ ] **Step 4: Add the Analytics Revenue KPI**

In `analytics/page.tsx`, alongside the existing `Promise.all([stats, campaigns])` load:

```ts
const orderTotals = await repo.sumOrderValueByBrand(ctx.brand.id);
```

Append one entry to the `kpis` array:

```ts
{
  label: "Revenue (closed won)",
  value: orderTotals.length === 0
    ? 0
    : orderTotals.map((t) => `${t.currency} ${t.total.toLocaleString()}`).join(", "),
  tracked: true,
},
```

- [ ] **Step 5: Start the dev server and manually verify**

Run: `npm run dev`, open `/pipeline` for a brand with at least one open opportunity.
Expected: every open opportunity shows a "Mark Won" form; submitting with a positive value flips its stage to "won," removes both action forms for that row, and the "Won" stat count increments. Open `/analytics` and confirm the new "Revenue (closed won)" card shows the submitted value.

- [ ] **Step 6: Commit**

```bash
git add "app/src/app/(app)/pipeline/page.tsx" "app/src/app/(app)/analytics/page.tsx"
git commit -m "feat(ui): add Mark Won form on Pipeline and Revenue KPI on Analytics"
```

---

### Task 6: Deploy and production verification (manual)

Not a code task — a checklist for whoever runs the actual deploy, since applying a real Supabase migration and confirming production behavior can't be automated by this plan.

- [ ] Apply `supabase/migrations/0026_orders.sql` to the production Supabase database (via the project's normal migration-apply process).
- [ ] Deploy the app (`app/scripts/deploy.sh`), confirm the health check passes.
- [ ] In production, open `/pipeline`, mark one real (or a deliberately disposable test) opportunity "Won" with a small value, confirm it sticks after a page reload.
- [ ] Open `/analytics`, confirm "Revenue (closed won)" reflects it.
- [ ] Confirm a second brand's Analytics page does *not* show that value (brand isolation holds in production, not just in the SQLite tests).

---

## Self-Review

**1. Spec coverage:** All six numbered design sections map to a task — schema (Task 1), repository (Task 2), service (Task 3), server action (Task 4), UI + Analytics (Task 5), and the design's own acceptance criteria are exercised by Task 3's tests plus Task 6's manual checklist. The design's "what's left to the builder" test list (reject non-positive value, create-one-order-and-transition, Analytics shows nonzero revenue) is covered by Task 3's and Task 6's steps respectively.

**2. Step scan:** Checked each step for either a decided signature/value or a runnable command; no "handle edge cases"-style placeholder steps remain.

**3. Type consistency:** `Order`/`NewOrder` (Task 2) are used identically in Task 3 (`closeOpportunityWon`'s return type), Task 4 (destructured from that return), and Task 5 (`prefillByOpportunity` keyed by the same `Quotation` fields). `pickQuotationForPrefill` is defined once in Task 3 and only ever imported, never redefined, in Task 5.

**4. Review Focus:** All five items each have an owning test: cross-brand rejection and brand-scoped summing (Task 2/3), idempotent-resubmission-keeps-original-value (Task 3), non-finite value rejection (Task 3), and quotation-prefill-with-nothing-usable (Task 3's `pickQuotationForPrefill` tests).

**5. Proportion:** The plan is longer than the design doc because it embeds exact SQL/TS signatures the design only described in prose — each code block is a signature-plus-body an implementer would otherwise have to re-derive from the existing driver files; none are filler.
