-- 0007_coverage_document_delete_fix.sql
--
-- Defect (found in review of 0006): the composite FK
--   application_document_coverage(document_id, brand_id)
--     REFERENCES supplier_document_library(id, brand_id) ON DELETE SET NULL
-- attempts to null BOTH referencing columns on document delete, but brand_id is
-- NOT NULL — any delete of a linked document would fail with a not-null
-- violation, and the intended semantics (unlink the coverage row) were never
-- actually safe. PostgreSQL 15's SET NULL (column_list) form is not portable
-- to the SQLite mirror, which does not support column-list referential actions.
--
-- Safe deletion strategy (identical on Supabase and SQLite): ON DELETE RESTRICT.
--   - An UNLINKED document can be deleted normally.
--   - A document referenced by application coverage CANNOT be deleted until the
--     coverage rows are explicitly removed or relinked first — so a delete can
--     never corrupt, orphan, or silently strip an application's evidence.
--   - brand_id is never touched by a delete action.
--
-- Idempotent: drops the defective 0006 constraint (whatever its auto-generated
-- name is) and any prior copy of the replacement before adding the corrected one.

do $$
declare c record;
begin
  for c in
    select con.conname
    from pg_constraint con
    where con.conrelid = 'application_document_coverage'::regclass
      and con.contype = 'f'
      and con.confrelid = 'supplier_document_library'::regclass
  loop
    execute format('alter table application_document_coverage drop constraint %I', c.conname);
  end loop;
end $$;

alter table application_document_coverage
  drop constraint if exists adc_document_same_brand_fk;

alter table application_document_coverage
  add constraint adc_document_same_brand_fk
  foreign key (document_id, brand_id)
  references supplier_document_library (id, brand_id)
  on delete restrict;
