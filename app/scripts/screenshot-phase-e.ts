/**
 * Capture real-app screenshots of the Phase E procurement dashboard.
 * Boots the production build against the LOCAL dev SQLite DB (which holds
 * the genuine tender data fetched by run-tender-discovery --driver=sqlite),
 * signs in with the dev admin account from .env.local (never printed),
 * and saves PNGs to ../docs/screenshots/. The server is always killed
 * before exit.
 */
import { spawn } from "node:child_process";
import path from "node:path";
import { loadEnvFiles } from "./lib/load-env";

const PORT = "4797";
const OUT = path.resolve(__dirname, "../../docs/screenshots");

async function waitForServer(url: string, timeoutMs = 60000) {
  const t0 = Date.now();
  while (Date.now() - t0 < timeoutMs) {
    try {
      const r = await fetch(url, { redirect: "manual" });
      if (r.status > 0) return;
    } catch { /* not up yet */ }
    await new Promise((r) => setTimeout(r, 1000));
  }
  throw new Error("server did not start");
}

async function main() {
  loadEnvFiles();
  const email = process.env.DEV_ADMIN_EMAIL;
  const password = process.env.DEV_ADMIN_PASSWORD;
  if (!email || !password) throw new Error("dev admin creds missing in env");

  const srv = spawn("npx", ["next", "start", "-p", PORT, "-H", "127.0.0.1"], {
    cwd: path.resolve(__dirname, ".."), shell: true, detached: true, stdio: "ignore",
    env: { ...process.env },
  });
  // srv.kill() only reaches the shell shell:true spawns - not the real
  // next-server it execs/forks into, which then survives as an orphan.
  // detached:true + signaling the negative pid hits the whole process group.
  const cleanup = () => { if (srv.pid) { try { process.kill(-srv.pid, "SIGTERM"); } catch { /* noop */ } } };
  process.on("exit", cleanup);

  try {
    await waitForServer(`http://127.0.0.1:${PORT}/login`);
    const { chromium } = await import("@playwright/test");
    const browser = await chromium.launch();
    const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
    const base = `http://127.0.0.1:${PORT}`;

    await page.goto(`${base}/login`);
    await page.getByLabel("Email").fill(email);
    await page.getByLabel("Password").fill(password);
    await page.getByRole("button", { name: "Sign in" }).click();
    await page.waitForURL(/\/dashboard/);

    const switchTo = async (label: string) => {
      await page.locator("select[name=brandId]").selectOption({ label });
      await page.getByRole("button", { name: "Switch" }).click();
      await page.waitForLoadState("networkidle");
      await page.getByRole("heading", { name: new RegExp(`— ${label}`) }).first().waitFor();
    };

    await switchTo("Soley B2B");
    await page.goto(`${base}/procurement`);
    await page.waitForLoadState("networkidle");
    await page.screenshot({ path: path.join(OUT, "phase-e-procurement-soley.png"), fullPage: true });

    await page.goto(`${base}/signals`);
    await page.waitForLoadState("networkidle");
    await page.screenshot({ path: path.join(OUT, "phase-e-signals-soley.png"), fullPage: true });

    await switchTo("Huanda Shop");
    await page.goto(`${base}/procurement`);
    await page.waitForLoadState("networkidle");
    await page.screenshot({ path: path.join(OUT, "phase-e-procurement-huanda.png"), fullPage: true });

    await browser.close();
    console.log("screenshots saved to", OUT);
  } finally {
    cleanup();
  }
}

main().catch((e) => { console.error(e); process.exit(1); });
