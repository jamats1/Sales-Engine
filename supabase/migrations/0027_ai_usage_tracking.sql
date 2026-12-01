-- 0027_ai_usage_tracking.sql
-- Roadmap P1 #6: AI-expenditure tracking. Reuses the existing
-- provider_attempts table (brand_id, provider, status, detail jsonb
-- already exist) rather than a new table — just widens the operation
-- enum so a real chat-completion call can be logged there too. Feature
-- name and token counts live in the existing `detail` jsonb column, no
-- new columns needed.

alter table provider_attempts drop constraint if exists provider_attempts_operation_check;
alter table provider_attempts add constraint provider_attempts_operation_check
  check (operation in ('search','contact_discovery','email_verification','ai_extract','ai_completion'));
