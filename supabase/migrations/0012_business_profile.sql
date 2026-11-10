-- 0012: Multi-business architecture — additive business profile.
-- Nullable JSONB, no default value: metadata-only change, no table rewrite,
-- fully reversible (drop column), no impact on existing rows.
-- Stores each business workspace's extended identity and configuration:
-- business model, products/services, markets, customer categories, ICPs,
-- personas, competitors, regulatory notes, commercial objectives, etc.
-- Scoring remains per (brand_id, company_id) in brand_companies — a
-- prospect is scored independently against every business.
alter table brands add column if not exists business_profile jsonb;
