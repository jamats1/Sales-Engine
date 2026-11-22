-- Phase 7, Task 2: product-to-customer matching engine. Products are
-- structured category records extracted from Soley's 3 real PDF catalogs
-- (Htlab reactors, CMM precision-measurement instruments, ALZX general lab
-- instruments) — never per-SKU, since the brief asks for category-level
-- matching, not a parts database. Matches are recomputed per company
-- (replace-all-for-company, not append) so re-scoring never accumulates
-- stale duplicate rows as evidence changes.
create table if not exists products (
  id uuid primary key default gen_random_uuid(),
  brand_id uuid not null references brands(id) on delete cascade,
  catalog_name text not null,
  category text not null,
  description text not null,
  industries text[] not null default '{}',
  source_url text,
  created_at timestamptz not null default now()
);
create index if not exists idx_products_brand on products(brand_id);

create table if not exists company_product_matches (
  id uuid primary key default gen_random_uuid(),
  brand_id uuid not null references brands(id) on delete cascade,
  company_id uuid not null references companies(id) on delete cascade,
  product_id uuid not null references products(id) on delete cascade,
  classification text not null check (classification in ('strong_fit', 'possible_fit', 'no_fit')),
  match_score int not null check (match_score >= 0 and match_score <= 100),
  reasoning text not null,
  recommended_approach text,
  computed_at timestamptz not null default now(),
  unique (brand_id, company_id, product_id)
);
create index if not exists idx_cpm_brand_company on company_product_matches(brand_id, company_id);

alter table products enable row level security;
drop policy if exists products_member_read on products;
create policy products_member_read on products
  for select using (is_brand_member(brand_id));
drop policy if exists products_admin_write on products;
create policy products_admin_write on products
  for insert with check (is_brand_admin(brand_id));
drop policy if exists products_admin_update on products;
create policy products_admin_update on products
  for update using (is_brand_admin(brand_id)) with check (is_brand_admin(brand_id));
drop policy if exists products_admin_delete on products;
create policy products_admin_delete on products
  for delete using (is_brand_admin(brand_id));

alter table company_product_matches enable row level security;
drop policy if exists cpm_member_read on company_product_matches;
create policy cpm_member_read on company_product_matches
  for select using (is_brand_member(brand_id));
drop policy if exists cpm_admin_write on company_product_matches;
create policy cpm_admin_write on company_product_matches
  for insert with check (is_brand_admin(brand_id));
drop policy if exists cpm_admin_update on company_product_matches;
create policy cpm_admin_update on company_product_matches
  for update using (is_brand_admin(brand_id)) with check (is_brand_admin(brand_id));
drop policy if exists cpm_admin_delete on company_product_matches;
create policy cpm_admin_delete on company_product_matches
  for delete using (is_brand_admin(brand_id));
