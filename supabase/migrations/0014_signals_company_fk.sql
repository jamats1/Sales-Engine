-- 0014: Repair schema drift — direct FK signals.company_id → companies.id.
-- The original 0002 migration created only the composite (brand_id,
-- company_id) FK to brand_companies. The Supabase driver embeds
-- companies(display_name) when listing signals, which PostgREST can only
-- resolve through a direct relationship. Zero orphan rows were verified
-- before adding this constraint. Additive and backward-compatible; the
-- SQLite driver joins in application code and is unaffected.
alter table signals
  add constraint signals_company_id_fkey
  foreign key (company_id) references companies(id);
