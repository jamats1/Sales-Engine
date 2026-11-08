/**
 * Create the dev admin user in Supabase Auth and grant admin membership
 * in both brands. Uses DEV_ADMIN_EMAIL / DEV_ADMIN_PASSWORD from .env.local
 * (never printed). Idempotent: re-running reuses the existing user.
 * Usage: npx tsx scripts/supabase-dev-user.ts
 */
import { loadEnvFiles } from "./lib/load-env";

async function main() {
  loadEnvFiles();
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  const email = process.env.DEV_ADMIN_EMAIL ?? "admin@salesengine.local";
  const password = process.env.DEV_ADMIN_PASSWORD;
  if (!url || !serviceKey || !password) {
    console.error("Need NEXT_PUBLIC_SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY and DEV_ADMIN_PASSWORD in .env.local");
    process.exit(1);
  }
  const { createClient } = await import("@supabase/supabase-js");
  const supabase = createClient(url, serviceKey, { auth: { persistSession: false } });

  // Find or create the auth user.
  let userId: string | null = null;
  const { data: list } = await supabase.auth.admin.listUsers({ perPage: 1000 });
  const existing = (list?.users ?? []).find((u) => u.email === email);
  if (existing) {
    userId = existing.id;
    console.log(`Auth user ${email} already exists (${userId})`);
  } else {
    const { data, error } = await supabase.auth.admin.createUser({
      email, password, email_confirm: true,
    });
    if (error) {
      console.error(`createUser failed: ${error.message}`);
      process.exit(1);
    }
    userId = data.user!.id;
    console.log(`Created auth user ${email} (${userId})`);
  }

  // Memberships in both brands.
  const { data: brands, error: bErr } = await supabase.from("brands").select("id, slug");
  if (bErr || !brands?.length) {
    console.error(`brands read failed: ${bErr?.message ?? "no rows"}`);
    process.exit(1);
  }
  for (const b of brands) {
    const { error } = await supabase
      .from("memberships")
      .upsert({ user_id: userId, brand_id: b.id, role: "admin" }, { onConflict: "user_id,brand_id" });
    if (error) {
      console.error(`membership upsert failed for ${b.slug}: ${error.message}`);
      process.exit(1);
    }
    console.log(`Admin membership ensured: ${b.slug}`);
  }
  console.log("Done. Sign in with the DEV_ADMIN_EMAIL / DEV_ADMIN_PASSWORD from your .env.local.");
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
