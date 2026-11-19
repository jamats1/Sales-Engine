-- Free email verification (no API key, no cost) - enabled by default,
-- unlike hunter_verify which stays disabled until an admin sets a key.
-- Mirrors migrations-sqlite.ts version 0017_free_email_verification.
insert into provider_settings (provider, label, kind, cost_tier, enabled, cost_per_call_cents, priority, notes) values
  ('free_verify', 'Free email verification (MX + disposable check)', 'verification', 'free', true, 0, 10, 'No API key needed - DNS mail-server check + an actively-maintained disposable-domain blocklist. No live SMTP probe, so it can only confirm a real problem (invalid) or pass with "accept_all" - never claims "verified".')
on conflict (provider) do nothing;
