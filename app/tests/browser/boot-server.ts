/**
 * Boot script for Playwright's webServer: seeds a throwaway SQLite DB with
 * dev users + fixture companies, then starts the production server.
 * The server must already be built (`npm run build` — enforced by the
 * "test:browser" npm script).
 */
import { spawn, spawnSync } from "node:child_process";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";

const appRoot = path.resolve(__dirname, "../..");
const tmp = mkdtempSync(path.join(tmpdir(), "sales-engine-smoke-"));
const PORT = process.env.SMOKE_PORT ?? "4789";

const env: NodeJS.ProcessEnv = {
  ...process.env,
  DATABASE_DRIVER: "sqlite",
  SQLITE_PATH: path.join(tmp, "smoke.db"),
  SESSION_SECRET: "smoke-secret-0123456789abcdef",
  DEV_ADMIN_EMAIL: "smoke-admin@salesengine.local",
  DEV_ADMIN_PASSWORD: "smoke-admin-password-1",
  DEV_RESEARCHER_EMAIL: "smoke-researcher@salesengine.local",
  DEV_RESEARCHER_PASSWORD: "smoke-researcher-pw-1",
  DISCOVERY_SKIP_WEBSITE_FETCH: "1",
  // Explicit, not accidental: Next.js skips .env.local when NODE_ENV=test
  // (by its own design), which is why this harness's login happened to
  // work under Vitest but not here — Playwright doesn't set that. Rather
  // than depend on that side effect, force open-allowlist mode directly,
  // the same way DATABASE_DRIVER/SQLITE_PATH above already override
  // whatever a real .env.local on this machine happens to contain.
  AUTHORIZED_EMAILS: "",
};

function run(script: string, args: string[]) {
  const res = spawnSync("npx", ["tsx", script, ...args], {
    cwd: appRoot, env, shell: true, stdio: "inherit",
  });
  if (res.status !== 0) {
    console.error(`boot: ${script} failed`);
    process.exit(1);
  }
}

run("scripts/dev-seed.ts", []);
run("scripts/import-csv.ts", ["soley-b2b", "tests/e2e/fixture-companies.csv", "10"]);

const srv = spawn("npx", ["next", "start", "-p", PORT, "-H", "127.0.0.1"], {
  cwd: appRoot, env, shell: true, stdio: "inherit",
});
const shutdown = () => srv.kill("SIGTERM");
process.on("SIGTERM", shutdown);
process.on("SIGINT", shutdown);
srv.on("exit", (code) => process.exit(code ?? 0));
