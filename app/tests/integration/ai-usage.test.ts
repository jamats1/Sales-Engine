/**
 * Roadmap P1 #6 (AI-expenditure visibility): provider_attempts already
 * tracked search/contact_discovery/email_verification calls per brand;
 * AI chat-completion calls had NO tracking anywhere (confirmed by reading
 * every ai.complete()/ai.extractClaims() call site — none logged
 * anything). This reuses the same table (operation = 'ai_completion',
 * feature + token counts in the existing `detail` jsonb) rather than a
 * new one.
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { SqliteRepository } from "@/server/db/sqlite";
import { setRepositoryForTesting } from "@/server/db";
import { seedBrands } from "@/server/seed/brands";

process.env.DATABASE_DRIVER = "sqlite";
process.env.SQLITE_PATH = ":memory:";

let repo: SqliteRepository;
let soleyId: string;
let huandaId: string;

beforeAll(async () => {
  repo = new SqliteRepository(":memory:");
  setRepositoryForTesting(repo);
  ({ soleyId, huandaId } = await seedBrands(repo));
});

afterAll(() => repo.close());

describe("AI usage tracking", () => {
  it("sums calls and tokens by feature for a brand", async () => {
    const since = new Date(Date.now() - 60_000).toISOString();
    await repo.recordProviderAttempt({
      brandId: soleyId, companyId: null, provider: "kie", operation: "ai_completion",
      status: "success", error: null, calls: 1, costCents: 0, results: 1, durationMs: 500,
      detail: { feature: "personalization", inputTokens: 100, outputTokens: 50 },
    });
    await repo.recordProviderAttempt({
      brandId: soleyId, companyId: null, provider: "kie", operation: "ai_completion",
      status: "success", error: null, calls: 1, costCents: 0, results: 1, durationMs: 400,
      detail: { feature: "personalization", inputTokens: 80, outputTokens: 40 },
    });
    await repo.recordProviderAttempt({
      brandId: soleyId, companyId: null, provider: "kie", operation: "ai_completion",
      status: "success", error: null, calls: 1, costCents: 0, results: 1, durationMs: 300,
      detail: { feature: "reply_classification", inputTokens: 200, outputTokens: 10 },
    });
    const usage = await repo.sumAiUsageByFeature(soleyId, since);
    const byFeature = new Map(usage.map((u) => [u.feature, u]));
    expect(byFeature.get("personalization")).toEqual({ feature: "personalization", calls: 2, inputTokens: 180, outputTokens: 90 });
    expect(byFeature.get("reply_classification")).toEqual({ feature: "reply_classification", calls: 1, inputTokens: 200, outputTokens: 10 });
  });

  it("never mixes another brand's usage into the total", async () => {
    const since = new Date(Date.now() - 60_000).toISOString();
    await repo.recordProviderAttempt({
      brandId: huandaId, companyId: null, provider: "kie", operation: "ai_completion",
      status: "success", error: null, calls: 1, costCents: 0, results: 1, durationMs: 100,
      detail: { feature: "personalization", inputTokens: 999999, outputTokens: 999999 },
    });
    const soleyUsage = await repo.sumAiUsageByFeature(soleyId, since);
    const total = soleyUsage.reduce((sum, u) => sum + u.inputTokens, 0);
    expect(total).toBeLessThan(999999);
  });

  it("excludes attempts from before the given cutoff", async () => {
    const future = new Date(Date.now() + 60_000).toISOString(); // nothing could be >= this
    const usage = await repo.sumAiUsageByFeature(soleyId, future);
    expect(usage).toEqual([]);
  });

  it("ignores non-ai_completion attempts (search/contact_discovery etc.)", async () => {
    const since = new Date(Date.now() - 60_000).toISOString();
    await repo.recordProviderAttempt({
      brandId: soleyId, companyId: null, provider: "hunter", operation: "contact_discovery",
      status: "success", error: null, calls: 1, costCents: 5, results: 1, durationMs: 100,
      detail: {},
    });
    const usage = await repo.sumAiUsageByFeature(soleyId, since);
    expect(usage.every((u) => u.feature !== undefined)).toBe(true);
    // The search/contact_discovery row has no "feature" in its detail at
    // all - it must never surface as a usage-by-feature row.
    const total = usage.reduce((sum, u) => sum + u.calls, 0);
    expect(total).toBe(3); // only the 3 ai_completion rows from the first test
  });
});
