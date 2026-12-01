import { expect, test, type Page } from "@playwright/test";

/**
 * Browser smoke tests against the production build with a seeded,
 * throwaway SQLite DB (see boot-server.ts). Covers the Sprint 0/1 +
 * validation-pass surface: auth boundary, dashboard, companies, review,
 * settings (configurable weights), brand isolation via workspace switch.
 *
 * The seeded fixture companies are imported into Soley; after login the
 * default workspace is the first brand alphabetically (Huanda), so every
 * test starts by explicitly switching to the Soley workspace.
 */

const ADMIN = "smoke-admin@salesengine.local";
const ADMIN_PW = "smoke-admin-password-1";

async function signInAndSwitchToSoley(page: Page) {
  await page.goto("/login");
  await page.getByLabel("Email").fill(ADMIN);
  await page.getByLabel("Password").fill(ADMIN_PW);
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page).toHaveURL(/\/dashboard/);
  // The workspace <select> auto-submits on change (app-shell.tsx) — there
  // is no separate "Switch" button to click. Confirmed by reading the
  // component: this is a real, intentional UX improvement (instant switch,
  // no second click), not a regression — this helper was just stale.
  const soleyBrandId = await page.locator("select[name=brandId] option", { hasText: "Soley B2B" }).getAttribute("value");
  await page.locator("select[name=brandId]").selectOption({ label: "Soley B2B" });
  // Verify the switch actually took effect server-side via the se_brand
  // cookie the switchBrandAction sets — not a dashboard heading. The
  // dashboard's heading text has since changed to a personalized greeting
  // unrelated to auth/switching, and re-auditing every other test's own
  // page-specific assertions in this file is out of scope for this fix.
  // (A client-side-only check, e.g. the <select>'s own value, would pass
  // even if the form never actually reached the server.)
  await expect.poll(async () => {
    const cookie = (await page.context().cookies()).find((c) => c.name === "se_brand");
    return cookie?.value;
  }, { timeout: 10_000 }).toBe(soleyBrandId);
}

test.beforeEach(async ({ page }) => {
  await signInAndSwitchToSoley(page);
});

test("login works and the dashboard renders brand stats", async ({ page }) => {
  // Heading is now a personalized greeting ("Welcome back, Admin."), not a
  // static brand title — match the stable prefix, not the whole string.
  await expect(page.getByRole("heading", { name: /Welcome back/ })).toBeVisible();
});

test("companies page lists imported prospects", async ({ page }) => {
  await page.goto("/companies");
  const rows = page.locator("table tbody tr");
  await expect(rows.first()).toBeVisible();
  expect(await rows.count()).toBeGreaterThan(0);
  await expect(page.getByText("E2E Industrial Co")).toBeVisible();
});

test("companies table sort headers are real clickable controls, not decoration", async ({ page }) => {
  await page.goto("/companies");
  const fitHeader = page.getByRole("button", { name: "Fit" });
  await expect(fitHeader).toBeVisible();

  await fitHeader.click();
  await expect(page).toHaveURL(/sort=fit&dir=desc/);
  await fitHeader.click();
  await expect(page).toHaveURL(/sort=fit&dir=asc/);

  // Industry/Status/Flags have no backend sort key and must stay plain
  // headers — never rendered as a misleading, non-functional button.
  await expect(page.locator("table thead button", { hasText: "Industry" })).toHaveCount(0);
});

test("company detail shows evidence with source links", async ({ page }) => {
  await page.goto("/companies");
  await page.locator("table tbody tr a").first().click();
  await expect(page).toHaveURL(/\/companies\//);
  await expect(page.getByText(/evidence/i).first()).toBeVisible();
});

test("review queue renders", async ({ page }) => {
  await page.goto("/review");
  await expect(page.getByRole("heading", { name: /Review Queue — Soley B2B/ })).toBeVisible();
});

test("settings shows configurable PRD weights and providers", async ({ page }) => {
  await page.goto("/settings");
  await expect(page.getByText(/Industry fit/)).toBeVisible();
  await expect(page.getByText(/Wikidata/)).toBeVisible();
  await expect(page.getByRole("button", { name: /Save weights/i })).toBeVisible();
  await expect(page.getByRole("button", { name: /Re-score all companies/i })).toBeVisible();
});

test("switching workspace to Huanda isolates the company list", async ({ page }) => {
  await page.goto("/companies");
  await expect(page.getByText("E2E Industrial Co")).toBeVisible(); // Soley data present
  // The workspace <select> auto-submits on change (app-shell.tsx) — there
  // is no separate "Switch" button, and the Dashboard heading is now a
  // personalized greeting, not a per-brand title — same findings as
  // signInAndSwitchToSoley above. Verify the switch via the se_brand
  // cookie the server action sets, not UI text.
  const huandaId = await page.locator("select[name=brandId] option", { hasText: "Huanda Shop" }).getAttribute("value");
  await page.locator("select[name=brandId]").selectOption({ label: "Huanda Shop" });
  await expect.poll(async () => {
    const cookie = (await page.context().cookies()).find((c) => c.name === "se_brand");
    return cookie?.value;
  }, { timeout: 10_000 }).toBe(huandaId);
  await page.goto("/companies");
  // Huanda has no companies in the smoke fixture: Soley rows must not leak.
  await expect(page.getByText("E2E Industrial Co")).toHaveCount(0);
});

// ── Phase C: commercial intelligence surfaces ────────────────

test("ICP segments page renders with the admin create form", async ({ page }) => {
  await page.goto("/segments");
  await expect(page.getByRole("heading", { name: /ICP Segments/ })).toBeVisible();
  await expect(page.getByRole("button", { name: /Create segment/i })).toBeVisible();
});

test("signals page renders with the record form", async ({ page }) => {
  await page.goto("/signals");
  await expect(page.getByRole("heading", { name: /Buying Signals/ })).toBeVisible();
  await expect(page.getByRole("button", { name: /Record signal/i })).toBeVisible();
});

test("contacts page renders with the approval-queue form", async ({ page }) => {
  await page.goto("/contacts");
  // Exact match: the page also has a "Contacts (N)" sub-heading elsewhere,
  // which a loose /Contacts/ pattern also matches (strict-mode violation).
  await expect(page.getByRole("heading", { name: "Contacts", exact: true })).toBeVisible();
  await expect(page.getByRole("button", { name: /Add to review queue/i })).toBeVisible();
});

test("company detail shows account research and six-dimension qualification", async ({ page }) => {
  await page.goto("/companies");
  await page.locator("table tbody tr a").first().click();
  await expect(page).toHaveURL(/\/companies\//);
  await expect(page.getByText("Account research profile")).toBeVisible();
  await expect(page.getByText("Qualification — six dimensions")).toBeVisible();
  await expect(page.getByText(/^Contacts \(/)).toBeVisible();
  await expect(page.getByText(/^Signals \(/)).toBeVisible();
});

// ── Phase D: provider engine (PERMA) ─────────────────────────

test("providers & budget page renders with free-first defaults", async ({ page }) => {
  await page.goto("/settings/providers");
  await expect(page.getByRole("heading", { name: /Providers & Budget/ })).toBeVisible();
  await expect(page.getByText(/Free-only mode/)).toBeVisible();
  await expect(page.getByText("Company website team/contact pages")).toBeVisible();
  await expect(page.getByText("Hunter.io", { exact: true }).first()).toBeVisible();
  await expect(page.getByRole("button", { name: /Save budget/i })).toBeVisible();
});

test("contact enrichment can be triggered from the providers page", async ({ page }) => {
  await page.goto("/settings/providers");
  await expect(page.getByRole("button", { name: /Run contact enrichment/i })).toBeVisible();
});

// ── Phase E: procurement intelligence ────────────────────────

test("procurement dashboard renders with run forms, stats and review queue", async ({ page }) => {
  await page.goto("/procurement");
  await expect(page.getByRole("heading", { name: /Procurement Intelligence — Soley B2B/ })).toBeVisible();
  await expect(page.getByRole("button", { name: /Run tender discovery/i })).toBeVisible();
  await expect(page.getByRole("button", { name: /Run GDELT signal monitor/i })).toBeVisible();
  await expect(page.getByText("Relevant tenders", { exact: true })).toBeVisible();
  await expect(page.getByText("Opportunities by country")).toBeVisible();
  await expect(page.getByText("Opportunities by category")).toBeVisible();
  await expect(page.getByText("High-priority organizations")).toBeVisible();
  await expect(page.getByText(/Review queue/)).toBeVisible();
});

test("procurement page is reachable from the nav and filters render", async ({ page }) => {
  await page.getByRole("link", { name: "Procurement" }).click();
  await expect(page).toHaveURL(/\/procurement/);
  await expect(page.getByRole("button", { name: "Filter" })).toBeVisible();
});

// ── Phase F Block 3: pipeline, awards, matching surfaces ─────

test("pipeline page renders and is reachable from the nav", async ({ page }) => {
  await page.getByRole("link", { name: "Pipeline" }).click();
  await expect(page).toHaveURL(/\/pipeline/);
  await expect(page.getByRole("heading", { name: /Commercial Pipeline/ })).toBeVisible();
  await expect(page.getByText(/Open opportunities/i)).toBeVisible();
});

test("awards page renders", async ({ page }) => {
  await page.goto("/awards");
  await expect(page.getByRole("heading", { name: /Award Intelligence/ })).toBeVisible();
});

test("matching page renders and is reachable from the nav", async ({ page }) => {
  await page.getByRole("link", { name: "Matching" }).click();
  await expect(page).toHaveURL(/\/matching/);
  await expect(page.getByRole("heading", { name: /Supplier Matching — Soley B2B/ })).toBeVisible();
});
