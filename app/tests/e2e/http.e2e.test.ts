/**
 * Basic end-to-end test against a REAL production server (next start):
 * login → discovery (via CLI import into the same DB) → review data → CSV export.
 * Uses a throwaway SQLite file; no browser automation (Playwright is backlog).
 * Requires `npm run build` to have run (enforced by the npm script).
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { spawn, spawnSync, type ChildProcess } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";

const PORT = 4400 + Math.floor(Math.random() * 400); // avoid zombie-port clashes between runs
const BASE = `http://127.0.0.1:${PORT}`;
const ADMIN = "e2e-admin@salesengine.local";
const ADMIN_PW = "e2e-admin-password-1";

let server: ChildProcess;
let tmp: string;
let cookie = "";
let soleyCookie = "";
let huandaCookie = "";

function runNode(script: string, args: string[], env: Record<string, string>) {
  const res = spawnSync("npx", ["tsx", script, ...args], {
    cwd: path.resolve(__dirname, "../.."),
    env: { ...process.env, ...env },
    shell: true,
    encoding: "utf8",
    timeout: 120_000,
  });
  if (res.status !== 0) {
    throw new Error(`script ${script} failed:\n${res.stdout}\n${res.stderr}`);
  }
  return res.stdout;
}

async function waitForServer(timeoutMs = 60_000): Promise<void> {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    try {
      const res = await fetch(`${BASE}/login`, { redirect: "manual" });
      if (res.status === 200) return;
    } catch {
      /* not up yet */
    }
    await new Promise((r) => setTimeout(r, 750));
  }
  throw new Error("server did not start in time");
}

beforeAll(async () => {
  tmp = mkdtempSync(path.join(tmpdir(), "sales-engine-e2e-"));
  const env: Record<string, string> = {
    DATABASE_DRIVER: "sqlite",
    SQLITE_PATH: path.join(tmp, "e2e.db"),
    SESSION_SECRET: "e2e-secret-0123456789abcdef",
    DEV_ADMIN_EMAIL: ADMIN,
    DEV_ADMIN_PASSWORD: ADMIN_PW,
    DEV_RESEARCHER_EMAIL: "e2e-researcher@salesengine.local",
    DEV_RESEARCHER_PASSWORD: "e2e-researcher-pw-1",
    DISCOVERY_SKIP_WEBSITE_FETCH: "1",
    // Explicit, not accidental: this harness's login has only ever worked
    // because Vitest sets NODE_ENV=test by default, which makes Next.js
    // skip loading .env.local (its own documented behavior) — so a real
    // AUTHORIZED_EMAILS in this machine's .env.local never applied. Force
    // open-allowlist mode directly rather than depend on that side effect.
    AUTHORIZED_EMAILS: "",
  };
  // Seed brands/users, then import a fixture CSV for Soley (discovery step).
  runNode("scripts/dev-seed.ts", [], env);
  runNode("scripts/import-csv.ts", ["soley-b2b", "tests/e2e/fixture-companies.csv", "10"], env);
  // Seed 3 real "sent" events for Soley only, so analytics tests can assert
  // on a genuinely nonzero *tracked* metric (Huanda stays at a real,
  // tracked zero) without needing a live SMTP send.
  runNode("tests/e2e/seed-email-events.ts", ["soley-b2b", "3"], env);
  // Start the production server. detached:true makes this process the
  // leader of its own process group, so the whole npx->next->next-server
  // chain it forks/execs through shares that group id - killing the group
  // (not just this one pid) is what afterAll actually needs below.
  server = spawn("npx", ["next", "start", "-p", String(PORT), "-H", "127.0.0.1"], {
    cwd: path.resolve(__dirname, "../.."),
    env: { ...process.env, ...env },
    shell: true,
    detached: true,
    stdio: "ignore",
  });
  await waitForServer();
}, 180_000);

afterAll(() => {
  // server.kill() only reaches the immediate shell `spawn(..., {shell:true})`
  // created - not the real next-server process it execs/forks into further
  // down, which then survives as an orphan. Signaling the negative pid hits
  // every process in the group (see the detached:true note above) instead.
  if (server?.pid) {
    try { process.kill(-server.pid, "SIGTERM"); } catch { /* already gone */ }
  }
  try {
    rmSync(tmp, { recursive: true, force: true });
  } catch {
    /* best effort on Windows */
  }
});

describe("auth boundary", () => {
  it("redirects unauthenticated page requests to /login", async () => {
    const res = await fetch(`${BASE}/dashboard`, { redirect: "manual" });
    expect([302, 307]).toContain(res.status);
    expect(res.headers.get("location")).toContain("/login");
  });

  it("rejects unauthenticated API requests with 401", async () => {
    const res = await fetch(`${BASE}/api/export/companies`, { redirect: "manual" });
    expect(res.status).toBe(401);
  });

  it("rejects wrong credentials", async () => {
    const res = await fetch(`${BASE}/api/auth/login`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ email: ADMIN, password: "wrong-password" }),
    });
    expect(res.status).toBe(401);
  });

  it("logs in with valid credentials and returns a session cookie", async () => {
    const res = await fetch(`${BASE}/api/auth/login`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ email: ADMIN, password: ADMIN_PW }),
    });
    expect(res.status).toBe(200);
    const setCookie = res.headers.get("set-cookie") ?? "";
    expect(setCookie).toContain("se_session=");
    cookie = setCookie.split(";")[0]!;
  });
});

describe("authenticated surface", () => {
  it("serves the dashboard to a logged-in user", async () => {
    const res = await fetch(`${BASE}/dashboard`, { headers: { cookie } });
    expect(res.status).toBe(200);
    const html = await res.text();
    expect(html).toContain("Dashboard");
  });

  it("exposes session + brand memberships via /api/auth/me", async () => {
    const res = await fetch(`${BASE}/api/auth/me`, { headers: { cookie } });
    expect(res.status).toBe(200);
    const json = await res.json();
    expect(json.user.email).toBe(ADMIN);
    expect(json.brands.map((b: { slug: string }) => b.slug).sort()).toEqual(["huanda-shop", "soley-b2b"]);
    // Subsequent brand-scoped tests use the Soley workspace (fixture data lives there).
    const soley = json.brands.find((b: { slug: string }) => b.slug === "soley-b2b")!;
    soleyCookie = `${cookie}; se_brand=${soley.id}`;
    const huanda = json.brands.find((b: { slug: string }) => b.slug === "huanda-shop")!;
    huandaCookie = `${cookie}; se_brand=${huanda.id}`;
  });

  it("exports the discovered companies as CSV (discovery → review data → export)", async () => {
    const res = await fetch(`${BASE}/api/export/companies`, { headers: { cookie: soleyCookie } });
    expect(res.status).toBe(200);
    expect(res.headers.get("content-type")).toContain("text/csv");
    const csv = await res.text();
    expect(csv).toContain("E2E Industrial Co");
    expect(csv).toContain("e2e-industrial.example.com");
    // The duplicate CSV row must NOT create a second record.
    expect(csv.match(/E2E Industrial Co/g)).toHaveLength(1);
    // Both fixture rows were imported into the Soley workspace; Huanda workspace
    // isolation is covered by the integration suite (separate evaluations per brand).
    expect(csv).toContain("E2E Homeware Co");
  });

  it("company detail page renders evidence and score explanation", async () => {
    const list = await fetch(`${BASE}/companies`, { headers: { cookie: soleyCookie } });
    const html = await list.text();
    const match = html.match(/\/companies\/([0-9a-f-]{36})/);
    expect(match).toBeTruthy();
    const detail = await fetch(`${BASE}/companies/${match![1]}`, { headers: { cookie: soleyCookie } });
    expect(detail.status).toBe(200);
    const dhtml = await detail.text();
    expect(dhtml).toContain("Evidence");
    expect(dhtml).toContain("Score explanation");
  });
});

// Regression coverage for the Settings-page crash: SettingsPage is a Server
// Component that used to call the client-only getTheme()/setTheme() helpers
// directly in its JSX, which throws server-side on every single render and
// takes down the whole page (not just the theme buttons). Covers both
// workspaces, since the same async function body runs for either brand.
describe("settings page renders for both workspaces (regression: getTheme() server/client crash)", () => {
  it("renders full content for the Soley workspace, with no RSC error digest", async () => {
    const res = await fetch(`${BASE}/settings`, { headers: { cookie: soleyCookie } });
    expect(res.status).toBe(200);
    const html = await res.text();
    expect(html).not.toContain('"digest"');
    expect(html).toContain("Environment");
    expect(html).toContain("Discovery providers");
    expect(html).toContain("Brand targeting");
    expect(html).toContain("Appearance");
    expect(html).toContain("Workspaces");
  });

  it("renders full content for the Huanda workspace, with no RSC error digest", async () => {
    const res = await fetch(`${BASE}/settings`, { headers: { cookie: huandaCookie } });
    expect(res.status).toBe(200);
    const html = await res.text();
    expect(html).not.toContain('"digest"');
    expect(html).toContain("Environment");
    expect(html).toContain("Discovery providers");
    expect(html).toContain("Brand targeting");
    expect(html).toContain("Appearance");
    expect(html).toContain("Workspaces");
  });

  it("the Appearance buttons are rendered by a Client Component, not evaluated on the server", async () => {
    const res = await fetch(`${BASE}/settings`, { headers: { cookie: soleyCookie } });
    const html = await res.text();
    // The three theme buttons now live in appearance-card.tsx's client bundle;
    // their icons/labels must still reach the page, just not inline-evaluated
    // by the server component's own JSX.
    expect(html).toContain("Light theme");
    expect(html).toContain("Dark theme");
    expect(html).toContain("System theme");
  });
});

// Regression coverage for the Analytics KPI accuracy fix.
//
// Traced every addEvent() call site in the codebase (send.ts, email-actions.ts,
// sync.ts): only "sent" and "replied" are ever written, for any provider.
// "delivered", "opened", "bounced" and "complaint" have NO writer anywhere —
// the resend/sendgrid/mailgun/ses webhook route records hard-bounces and
// complaints as suppression entries, never as an email_event, and nothing
// confirms final inbox delivery or a pixel-based open for any provider,
// including SMTP. So those four are not "currently zero" — they are
// structurally unable to be anything else today. Before this fix, all six
// KPIs rendered as plain numbers, indistinguishable from real measurements.
//
// "Emails sent" is seeded to a real nonzero value (3) for Soley only, so
// these tests also prove a genuinely tracked, nonzero metric renders as a
// real number — not just that zeros get a dash.
describe("analytics KPIs show real tracked numbers vs. an honest 'not tracked' dash", () => {
  it("Soley: tracked metrics show real numbers (nonzero Sent, zero Replies); untracked metrics show a dash with no numeric 0 anywhere", async () => {
    const res = await fetch(`${BASE}/analytics`, { headers: { cookie: soleyCookie } });
    expect(res.status).toBe(200);
    const html = await res.text();

    // Tracked, nonzero: the real seeded count, not a dash.
    expect(html).toMatch(/kpi-label">Emails sent<\/div><div class="kpi-value[^"]*">3</);
    // Tracked, genuinely zero: a real "0", not a dash, not a caption.
    expect(html).toMatch(/kpi-label">Replies<\/div><div class="kpi-value[^"]*">0</);

    // Untracked: every one of these renders as a dash, never as "0".
    for (const label of ["Delivered", "Opened", "Bounces", "Complaints"]) {
      expect(html).toMatch(new RegExp(`kpi-label">${label}</div><div class="kpi-value[^"]*">—<`));
    }
    expect(html).not.toMatch(/kpi-label">Delivered<\/div><div class="kpi-value[^"]*">0</);
    expect(html).not.toMatch(/kpi-label">Bounces<\/div><div class="kpi-value[^"]*">0</);
    expect(html).not.toMatch(/kpi-label">Complaints<\/div><div class="kpi-value[^"]*">0</);
    expect(html).not.toMatch(/kpi-label">Opened<\/div><div class="kpi-value[^"]*">0</);

    // Exactly 4 untracked metrics × the page's 2x SSR/RSC-hydration
    // duplication (confirmed empirically) = 8. If a tracked metric ever
    // leaked a caption, or an untracked one lost its caption, this changes.
    const occurrences = (html.match(/Not tracked yet/g) ?? []).length;
    expect(occurrences).toBe(8);
  });

  it("Huanda: a genuinely zero tracked metric (Sent) still shows a real 0, not a dash — the distinction is about trackability, not the observed value", async () => {
    const res = await fetch(`${BASE}/analytics`, { headers: { cookie: huandaCookie } });
    expect(res.status).toBe(200);
    const html = await res.text();
    // Huanda received no seeded events — Sent is a real, trustworthy zero.
    expect(html).toMatch(/kpi-label">Emails sent<\/div><div class="kpi-value[^"]*">0</);
    expect(html).not.toMatch(/kpi-label">Emails sent<\/div><div class="kpi-value[^"]*">—</);
    // Still untracked regardless of Huanda having zero activity overall.
    expect(html).toMatch(/kpi-label">Opened<\/div><div class="kpi-value[^"]*">—</);
  });
});
