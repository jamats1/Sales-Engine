-- ═════════════════════════════════════════════════════════════
-- Migration 0022 — Tavily search provider
--
-- Google's Custom Search JSON API closed to new customers on 2026-01-20
-- (full shutdown 2027-01-01). Tavily (docs.tavily.com) is the new primary
-- full-web company-discovery provider: free tier 1,000 search credits/
-- month, no card required. Requires TAVILY_API_KEY. google_cse stays
-- registered (harmless, shows "setup required") for any pre-existing
-- eligible account; wikidata and csv are unaffected.
--
-- Idempotent: safe to re-run. Mirrors migrations-sqlite.ts version
-- 0019_tavily_search_provider.
-- ═════════════════════════════════════════════════════════════
insert into provider_settings (provider, label, kind, cost_tier, enabled, cost_per_call_cents, priority, notes) values
  ('tavily', 'Tavily Web Search', 'discovery', 'free', true, 0, 25, 'Free tier 1,000 search credits/month, no card required; requires TAVILY_API_KEY.')
on conflict (provider) do nothing;
