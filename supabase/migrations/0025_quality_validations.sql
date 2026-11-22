-- Phase 8, section 3: Autonomous Quality Control engine — human-in-the-loop
-- variant (explicit choice: build real validation/confidence scoring, but
-- nothing here auto-applies a correction or auto-accepts a record. Every
-- row is a RECOMMENDATION for a human to accept/reject, never a write to
-- the underlying company/contact record by itself).
create table if not exists quality_validations (
  id uuid primary key default gen_random_uuid(),
  brand_id uuid not null references brands(id) on delete cascade,
  entity_type text not null check (entity_type in ('company', 'contact')),
  entity_id uuid not null,
  validation_version text not null,
  checks_performed jsonb not null default '[]',
  confidence_score int not null check (confidence_score >= 0 and confidence_score <= 100),
  detected_issues jsonb not null default '[]',
  proposed_corrections jsonb not null default '[]',
  evidence_refs jsonb not null default '[]',
  recommended_disposition text not null check (recommended_disposition in ('accept', 'qualify', 'research', 'quarantine', 'reject')),
  review_status text not null default 'pending' check (review_status in ('pending', 'accepted', 'rejected')),
  reviewed_by uuid,
  reviewed_at timestamptz,
  validated_at timestamptz not null default now()
);
create index if not exists idx_qv_brand_entity on quality_validations(brand_id, entity_type, entity_id);
create index if not exists idx_qv_brand_status on quality_validations(brand_id, review_status);

alter table quality_validations enable row level security;
drop policy if exists qv_member_read on quality_validations;
create policy qv_member_read on quality_validations
  for select using (is_brand_member(brand_id));
drop policy if exists qv_admin_write on quality_validations;
create policy qv_admin_write on quality_validations
  for insert with check (is_brand_admin(brand_id));
drop policy if exists qv_admin_update on quality_validations;
create policy qv_admin_update on quality_validations
  for update using (is_brand_admin(brand_id)) with check (is_brand_admin(brand_id));
drop policy if exists qv_admin_delete on quality_validations;
create policy qv_admin_delete on quality_validations
  for delete using (is_brand_admin(brand_id));
