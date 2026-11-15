/**
 * Workspace isolation (Phase 4N).
 *
 * Found via a dedicated audit after the user asked to "make sure each
 * workspace is independent." Three real bugs, all closed here:
 *
 *  1. Business Management actions checked the caller's role in whichever
 *     brand happened to be active in their own session, not in the brand
 *     the action actually targeted - so an admin of Brand A could edit,
 *     rewrite the scoring config of, or deactivate Brand B just by sending
 *     Brand B's id, which the Business Management pages themselves used to
 *     render a working link to for every business on the platform.
 *  2. Suppression removal (unsubscribe/bounce/complaint blocks) took no
 *     brand at all - any admin could delete another brand's suppression
 *     row by id, silently re-enabling outreach to a contact who opted out
 *     of a completely different business.
 *  3. (Covered separately in tests/integration/supplier-registration.test.ts
 *     and suppliers-assess.test.ts) supplier registration opportunities had
 *     the same "shows non-matches" bug already fixed for tenders.
 */
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { SqliteRepository } from "@/server/db/sqlite";
import { setRepositoryForTesting } from "@/server/db";
import { seedBrands } from "@/server/seed/brands";

process.env.DATABASE_DRIVER = "sqlite";
process.env.SQLITE_PATH = ":memory:";
process.env.SESSION_SECRET ||= "test-secret-0123456789abcdef";

let fakeUserId = "";
let fakeBrandId = "";
vi.mock("@/server/auth/session", () => ({
  getSessionUser: async () => ({ id: fakeUserId, email: "soley-admin@internal.example", name: "Soley Admin" }),
  getActiveBrandId: async () => fakeBrandId,
}));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));

let repo: SqliteRepository;
let soleyId: string;
let huandaId: string;
let soleyAdminId: string;

function formData(fields: Record<string, string>) {
  const fd = new FormData();
  for (const [k, v] of Object.entries(fields)) fd.set(k, v);
  return fd;
}

beforeAll(async () => {
  repo = new SqliteRepository(":memory:");
  setRepositoryForTesting(repo);
  const seeded = await seedBrands(repo);
  soleyId = seeded.soleyId;
  huandaId = seeded.huandaId;
  // Admin of Soley ONLY - never a member of Huanda.
  soleyAdminId = await repo.createUser("soley-admin@internal.example", "Soley Admin", "soley-password-123");
  await repo.addMembership(soleyAdminId, soleyId, "admin");
  fakeUserId = soleyAdminId;
  fakeBrandId = soleyId;
});

afterEach(() => vi.clearAllMocks());

describe("Business Management actions are scoped to the target business, not the caller's active one", () => {
  it("refuses to rename another business the caller isn't a member of", async () => {
    const { updateBusinessBasicsAction } = await import("@/server/business-actions");
    const huandaBefore = await repo.getBrand(huandaId);

    await expect(updateBusinessBasicsAction(
      { error: null },
      formData({ brandId: huandaId, name: "Hijacked Name", domain: "hijacked.example" }),
    )).rejects.toThrow(/not a member/i);

    const huandaAfter = await repo.getBrand(huandaId);
    expect(huandaAfter?.name).toBe(huandaBefore?.name);
    expect(huandaAfter?.domain).toBe(huandaBefore?.domain);
  });

  it("refuses to rewrite another business's profile and scoring config", async () => {
    const { updateBusinessProfileAction } = await import("@/server/business-actions");
    const huandaBefore = await repo.getBrand(huandaId);

    await expect(updateBusinessProfileAction(
      { error: null },
      formData({ brandId: huandaId, businessModel: "hijacked", industries: "hijacked-industry" }),
    )).rejects.toThrow(/not a member/i);

    const huandaAfter = await repo.getBrand(huandaId);
    expect(huandaAfter?.targetConfig.industries).toEqual(huandaBefore?.targetConfig.industries);
    expect(huandaAfter?.businessProfile?.businessModel).toBe(huandaBefore?.businessProfile?.businessModel);
  });

  it("refuses to deactivate another business", async () => {
    const { setBusinessActiveAction } = await import("@/server/business-actions");
    await expect(setBusinessActiveAction(huandaId, false)).rejects.toThrow(/not a member/i);
    expect((await repo.getBrand(huandaId))?.active).toBe(true);
  });

  it("still allows a real admin to manage their OWN business", async () => {
    const { updateBusinessBasicsAction } = await import("@/server/business-actions");
    const r = await updateBusinessBasicsAction(
      { error: null },
      formData({ brandId: soleyId, name: "Soley B2B", domain: "soleyb2b.com" }),
    );
    expect(r.error).toBeNull();
    expect((await repo.getBrand(soleyId))?.domain).toBe("soleyb2b.com");
  });
});

describe("Suppression removal is scoped to the brand that owns the row", () => {
  it("does not delete another brand's suppression when ids are known but brands don't match", async () => {
    await repo.addSuppression({ brandId: huandaId, emailAddress: "opted-out@example.com", reason: "unsubscribe", source: "test" });
    const huandaRow = (await repo.listSuppressions(huandaId, {})).items.find((s) => s.emailAddress === "opted-out@example.com")!;
    expect(huandaRow).toBeTruthy();

    // Soley tries to remove it using Huanda's real row id, scoped to its own brand.
    await repo.removeSuppression(huandaRow.id, soleyId);
    const stillThere = (await repo.listSuppressions(huandaId, {})).items.find((s) => s.id === huandaRow.id);
    expect(stillThere).toBeTruthy(); // untouched

    // The owning brand can remove its own row.
    await repo.removeSuppression(huandaRow.id, huandaId);
    expect((await repo.listSuppressions(huandaId, {})).items.find((s) => s.id === huandaRow.id)).toBeUndefined();
  });

  it("removeSuppressionAction scopes the delete to the caller's own active brand", async () => {
    await repo.addSuppression({ brandId: huandaId, emailAddress: "blocked-elsewhere@example.com", reason: "hard_bounce", source: "test" });
    const huandaRow = (await repo.listSuppressions(huandaId, {})).items.find((s) => s.emailAddress === "blocked-elsewhere@example.com")!;

    const { removeSuppressionAction } = await import("@/server/email-actions");
    const r = await removeSuppressionAction(huandaRow.id); // caller's active brand is Soley
    expect(r.error).toBeNull(); // the action itself doesn't know about other brands' rows, so it reports success...
    // ...but the delete was scoped to Soley, so Huanda's real row survives untouched.
    expect((await repo.listSuppressions(huandaId, {})).items.find((s) => s.id === huandaRow.id)).toBeTruthy();
  });
});
