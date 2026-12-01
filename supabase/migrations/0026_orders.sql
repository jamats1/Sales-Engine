-- 0026_orders.sql
-- Orders / revenue tracking (Approach A, minimal): one order per opportunity,
-- created when an opportunity is marked "won". See
-- docs/superpowers/specs/2026-12-01-orders-revenue-tracking-design.md.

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
