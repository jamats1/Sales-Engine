import { expect, test, type Page } from "@playwright/test";

/**
 * Real-browser coverage for self-service "Add Business" onboarding: create
 * -> fill profile -> analyze with AI (must degrade gracefully, never block
 * onboarding) -> pause/resume -> switch workspace -> create an ICP segment
 * -> confirm it does NOT leak into another business.
 *
 * boot-server.ts never sets AI_PROVIDER, so getAiProvider() here is always
 * the Noop/"none" provider - this test exercises the "no AI configured"
 * degrade path, not a real paid AI call (that's verified manually, once,
 * against production - see the delivery report).
 */

const ADMIN = "smoke-admin@salesengine.local";
const ADMIN_PW = "smoke-admin-password-1";
const BIZ_NAME = `Beauty nBlack Test ${Date.now()}`;
// RFC 2606 .invalid TLD: guaranteed, instant DNS failure everywhere, no
// dependency on this sandbox's real network egress policy.
const BIZ_DOMAIN = "beauty-nblack-test.invalid";
const SEGMENT_NAME = `Test segment ${Date.now()}`;

async function signIn(page: Page) {
  await page.goto("/login");
  await page.getByLabel("Email").fill(ADMIN);
  await page.getByLabel("Password").fill(ADMIN_PW);
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page).toHaveURL(/\/dashboard/);
}

async function switchTo(page: Page, label: string) {
  const id = await page.locator("select[name=brandId] option", { hasText: label }).getAttribute("value");
  await page.locator("select[name=brandId]").selectOption({ label });
  await expect
    .poll(async () => (await page.context().cookies()).find((c) => c.name === "se_brand")?.value)
    .toBe(id);
  return id;
}

test("create, configure, analyze, activate, switch, and isolate a new business", async ({ page }) => {
  await signIn(page);

  // 1. Create
  await page.goto("/settings/businesses");
  await page.getByLabel("Business name *").fill(BIZ_NAME);
  await page.getByLabel("Website / domain").fill(BIZ_DOMAIN);
  await page.getByRole("button", { name: "Create business" }).click();
  const row = page.locator("li", { hasText: BIZ_NAME });
  const manageLink = row.getByRole("link", { name: "Manage" });
  // The list is a Server Component that re-fetches after the action's
  // revalidatePath - wait for the real "ready to click" signal (the link
  // itself, stably attached) rather than racing a click against that
  // in-flight re-render.
  await expect(manageLink).toBeVisible();
  await manageLink.click();
  await expect(page).toHaveURL(/\/settings\/businesses\/[a-z0-9-]+$/, { timeout: 15_000 });
  const detailUrl = page.url();

  // 2. Fill profile manually
  await page.getByLabel("Business description").fill("African hair and beauty products distributor.");
  await page.getByRole("button", { name: "Save business profile" }).click();
  await expect(page.getByText("Saved.")).toBeVisible();

  // 3. Analyze with AI - must degrade gracefully, never block onboarding
  await page.getByRole("button", { name: "Analyze business with AI" }).click();
  await expect(page.getByText(/Could not reach|no AI provider is configured/i)).toBeVisible();
  await expect(page.getByText(/fill in the business profile manually/i)).toBeVisible();
  await expect(page.getByRole("button", { name: "Save business profile" })).toBeEnabled();
  await expect(page).toHaveURL(detailUrl); // sanity: still on the same business's page

  // 4. Pause / resume (previously-dead setBusinessActiveAction button)
  await expect(page.getByRole("button", { name: "Pause business" })).toBeVisible();
  await page.getByRole("button", { name: "Pause business" }).click();
  await expect(page.getByText("inactive")).toBeVisible({ timeout: 15_000 });
  await page.getByRole("button", { name: "Resume business" }).click();
  await expect(page.getByText("active")).toBeVisible({ timeout: 15_000 });

  // 5. Switch to the new business. switchTo()'s se_brand-cookie poll is the
  // real, server-confirmed proof of the switch (the dashboard heading is a
  // personalized greeting with no brand name in it, so it can't be used
  // here) - step 7 below double-checks it from the data side (isolation).
  await switchTo(page, BIZ_NAME);

  // 6. Create an ICP segment while active in the new business
  await page.goto("/segments");
  await page.getByLabel("Segment name").fill(SEGMENT_NAME);
  await page.getByRole("button", { name: "Create segment" }).click();
  await expect(page.getByText(SEGMENT_NAME)).toBeVisible();

  // 7. Isolation: switching to Soley must not leak the new segment
  await switchTo(page, "Soley B2B");
  await page.goto("/segments");
  await expect(page.getByText(SEGMENT_NAME)).toHaveCount(0);
});
