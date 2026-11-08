/**
 * Brand isolation check on the MIGRATED dataset (Master Brief step 6).
 * Creates one throwaway user per brand, signs in as each via PostgREST,
 * and asserts each sees exactly their own brand's migrated companies.
 * Expected: soley user → 70, huanda user → 83. Cleans up afterwards.
 */
import { loadEnvFiles } from "./lib/load-env";

const EMAIL_A = "iso-check-soley@salesengine.test";
const EMAIL_B = "iso-check-huanda@salesengine.test";
const PASSWORD = "iso-check-password-123!";
const EXPECTED: Record<string, number> = { "soley-b2b": 70, "huanda-shop": 83 };

async function main() {
  loadEnvFiles();
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL!;
  const anon = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!;
  const service = process.env.SUPABASE_SERVICE_ROLE_KEY!;
  const { createClient } = await import("@supabase/supabase-js");
  const admin = createClient(url, service, { auth: { persistSession: false } });

  // Clean previous leftovers.
  const { data: list } = await admin.auth.admin.listUsers({ perPage: 1000 });
  for (const u of list?.users ?? []) {
    if (u.email === EMAIL_A || u.email === EMAIL_B) await admin.auth.admin.deleteUser(u.id);
  }

  const { data: brands } = await admin.from("brands").select("id, slug");
  const soleyId = brands!.find((b) => b.slug === "soley-b2b")!.id;
  const huandaId = brands!.find((b) => b.slug === "huanda-shop")!.id;

  let failures = 0;
  const created: string[] = [];
  try {
    for (const [email, brandId, slug] of [[EMAIL_A, soleyId, "soley-b2b"], [EMAIL_B, huandaId, "huanda-shop"]] as const) {
      const { data, error } = await admin.auth.admin.createUser({ email, password: PASSWORD, email_confirm: true });
      if (error) throw new Error(`createUser ${slug}: ${error.message}`);
      created.push(data.user!.id);
      const { error: mErr } = await admin.from("memberships").insert({ user_id: data.user!.id, brand_id: brandId, role: "sales" });
      if (mErr) throw new Error(`membership ${slug}: ${mErr.message}`);

      const client = createClient(url, anon, { auth: { persistSession: false } });
      const { error: sErr } = await client.auth.signInWithPassword({ email, password: PASSWORD });
      if (sErr) throw new Error(`sign-in ${slug}: ${sErr.message}`);
      const { count, error: cErr } = await client.from("brand_companies").select("*", { count: "exact", head: true });
      if (cErr) throw new Error(`query ${slug}: ${cErr.message}`);
      const ok = count === EXPECTED[slug];
      console.log(`${ok ? "PASS" : "FAIL"} ${slug} user sees ${count} companies (expected ${EXPECTED[slug]})`);
      if (!ok) failures++;

      // Cross-brand negative check: the other brand's row count must be invisible.
      const otherId = slug === "soley-b2b" ? huandaId : soleyId;
      const { count: crossCount } = await client.from("brand_companies").select("*", { count: "exact", head: true }).eq("brand_id", otherId);
      const crossOk = crossCount === 0;
      console.log(`${crossOk ? "PASS" : "FAIL"} ${slug} user sees ${crossCount} rows of the other brand (expected 0)`);
      if (!crossOk) failures++;
    }
  } finally {
    for (const id of created) await admin.auth.admin.deleteUser(id);
  }
  console.log(failures === 0 ? "BRAND ISOLATION ON MIGRATED DATA: PASSED" : "BRAND ISOLATION: FAILED");
  process.exit(failures === 0 ? 0 : 1);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
