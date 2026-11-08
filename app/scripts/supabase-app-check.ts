/**
 * Full-app smoke check against a RUNNING server that uses the Supabase
 * driver: login via the credentials API, load dashboard + settings,
 * confirm the driver badge reads "supabase". Prints PASS/FAIL lines only —
 * never any credential. Usage: npx tsx scripts/supabase-app-check.ts [port]
 */
import { loadEnvFiles } from "./lib/load-env";

async function main() {
  loadEnvFiles();
  const port = process.argv[2] ?? "4810";
  const base = `http://127.0.0.1:${port}`;
  const email = process.env.DEV_ADMIN_EMAIL ?? "admin@salesengine.local";
  const password = process.env.DEV_ADMIN_PASSWORD ?? "";

  const login = await fetch(`${base}/api/auth/login`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ email, password }),
  });
  const cookie = login.headers.get("set-cookie") ?? "";
  console.log(`login: ${login.status === 200 ? "PASS" : `FAIL (${login.status})`}`);
  if (login.status !== 200) process.exit(1);

  const dash = await fetch(`${base}/dashboard`, { headers: { cookie } });
  const dashText = await dash.text();
  console.log(`dashboard: ${dash.status === 200 && dashText.includes("Dashboard —") ? "PASS" : `FAIL (${dash.status})`}`);

  const settings = await fetch(`${base}/settings`, { headers: { cookie } });
  const settingsText = await settings.text();
  const badge = settingsText.match(/>(sqlite|supabase)<\/span>|>(sqlite|supabase)</);
  const driverOk = settings.status === 200 && /supabase/i.test(badge?.[0] ?? "") ;
  console.log(`settings driver=supabase: ${driverOk ? "PASS" : `FAIL (badge: ${badge?.[0] ?? "not found"})`}`);

  const brands = await fetch(`${base}/companies`, { headers: { cookie } });
  console.log(`companies page: ${brands.status === 200 ? "PASS" : `FAIL (${brands.status})`}`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
