# Supabase provisioning guide (free tier)

Step-by-step setup for the production-shaped stack: Postgres + Auth + RLS.
Everything here uses the Supabase free plan. Estimated time: 15 minutes.

## 1. Create the project

1. Go to https://supabase.com and sign in (GitHub account works).
2. **New project** → choose your organization → name e.g. `sales-engine`.
3. Set a strong database password — **save it**, you need it for `SUPABASE_DB_URL`.
4. Region: pick the closest to the Hostinger deployment target
   (e.g. `eu-central-1` for a European VPS).
5. Wait ~2 minutes for provisioning.

## 2. Collect credentials

Dashboard → **Settings → API**:

- `Project URL` → `NEXT_PUBLIC_SUPABASE_URL`
- `anon public` key → `NEXT_PUBLIC_SUPABASE_ANON_KEY`
- `service_role` key → `SUPABASE_SERVICE_ROLE_KEY` (server-only; never in the browser)

Dashboard → **Settings → Database → Connection string → URI**
(use the **connection pooler** string, port 6543 or 5432 as offered):

- replace `[YOUR-PASSWORD]` with the database password → `SUPABASE_DB_URL`

## 3. Apply schema + seed

Put the four values into `app/.env.local` (gitignored — never commit), then:

```bash
cd app
npx tsx scripts/supabase-apply.ts
```

Expected output: both SQL files applied, all 11 public tables listed with
`RLS ENABLED`, and `Brands seeded: huanda-shop, soley-b2b`.

The script is idempotent — re-running it is safe.

## 4. Create the login users

Authentication is Supabase Auth (email + password). Create users either in
Dashboard → **Authentication → Users → Add user**, or via SQL.
A profile row is auto-created by the `handle_new_user` trigger from `seed.sql`.

Then grant brand memberships (Dashboard → SQL Editor):

```sql
-- replace with the real auth user UUID(s) from Authentication → Users
insert into memberships (user_id, brand_id, role)
select '<auth-user-uuid>', id, 'admin' from brands where slug = 'soley-b2b';

insert into memberships (user_id, brand_id, role)
select '<auth-user-uuid>', id, 'admin' from brands where slug = 'huanda-shop';
```

## 5. Verify RLS with real tests

```bash
cd app
# set in .env.local: RUN_SUPABASE_TESTS=1
npx vitest run tests/integration/rls.supabase.test.ts
```

**Network note (China / proxied networks):** Node's fetch does not use the
system proxy by default. If `*.supabase.co` is unreachable directly, run with:

```bash
NODE_USE_ENV_PROXY=1 HTTPS_PROXY=http://127.0.0.1:7890 npx vitest run tests/integration/rls.supabase.test.ts
```

The suite skips itself with a clear warning when the project is unreachable,
so plain `npm test` never fails for network reasons. The same proxy env is
needed when running the app itself against Supabase (`next dev`/`next start`)
and for `scripts/supabase-dev-user.ts`.

The suite creates two throwaway users (one per brand), signs in via PostgREST
with each user's JWT, and asserts: each sees only their own brand's rows,
cross-brand writes are rejected, and anonymous access returns zero rows.
All fixtures are cleaned up afterwards.

## 6. Switch the app to Supabase

```bash
# .env.local
DATABASE_DRIVER=supabase
```

Restart `npm run dev`. The Settings page shows `Data driver: supabase`.
To return to local dev: `DATABASE_DRIVER=sqlite` (the SQLite file is untouched).

## Cost

$0 on the free plan (500 MB database, 2 GB bandwidth, 50k monthly active users).
No credit card required. The only future cost driver would be database size.
