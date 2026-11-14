-- Named catalog/product links a business maintains, so a sequence step can
-- personalize {{catalog_url}} per recipient (matched by industry) instead
-- of one hardcoded link pasted into every message (Phase 4 backlog item:
-- "catalog-link selection by prospect type", previously confirmed absent).
create table if not exists catalog_links (
  id uuid primary key default gen_random_uuid(),
  brand_id uuid not null references brands(id) on delete cascade,
  label text not null,
  url text not null,
  industry_tag text,
  is_default boolean not null default false,
  created_at timestamptz not null default now()
);
create index if not exists idx_catalog_links_brand on catalog_links(brand_id);

alter table catalog_links enable row level security;

drop policy if exists catalog_links_member_read on catalog_links;
create policy catalog_links_member_read on catalog_links
  for select using (is_brand_member(brand_id));

drop policy if exists catalog_links_admin_write on catalog_links;
create policy catalog_links_admin_write on catalog_links
  for insert with check (is_brand_admin(brand_id));
drop policy if exists catalog_links_admin_update on catalog_links;
create policy catalog_links_admin_update on catalog_links
  for update using (is_brand_admin(brand_id)) with check (is_brand_admin(brand_id));
drop policy if exists catalog_links_admin_delete on catalog_links;
create policy catalog_links_admin_delete on catalog_links
  for delete using (is_brand_admin(brand_id));
