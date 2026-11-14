/**
 * Catalog links (Phase 4) — "choose which catalog link should go to this
 * type of buyer", previously confirmed absent from the sequence editor.
 *
 * Covers, on in-memory SQLite:
 *  1. {{catalog_url}} resolves to the catalog whose industryTag matches the
 *     recipient's own industry (loose, case-insensitive, either-direction
 *     substring match).
 *  2. No match falls back to whichever catalog is marked default.
 *  3. No catalogs configured at all - the token is left untouched, never
 *     fabricated (same "never invent a value" rule as every other
 *     personalization variable).
 *  4. Catalog links are strictly brand-scoped, like everything else.
 *  5. Only an admin can add or remove one.
 */
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { SqliteRepository } from "@/server/db/sqlite";
import { setRepositoryForTesting } from "@/server/db";
import { seedBrands } from "@/server/seed/brands";
import { personalize } from "@/server/email/guards";
import { resolveCatalogUrl } from "@/server/email/send";

process.env.DATABASE_DRIVER = "sqlite";
process.env.SQLITE_PATH = ":memory:";
process.env.SESSION_SECRET ||= "test-secret-0123456789abcdef";

let fakeUserId = "";
let fakeBrandId = "";
let fakeRole: "admin" | "researcher" | "sales" = "admin";
vi.mock("@/server/auth/session", () => ({
  getSessionUser: async () => ({ id: fakeUserId, email: "admin@internal.example", name: "Admin" }),
  getActiveBrandId: async () => fakeBrandId,
}));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));

let repo: SqliteRepository;
let soleyId: string;
let huandaId: string;
let adminId: string;
let salesId: string;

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
  adminId = await repo.createUser("admin@internal.example", "Admin", "admin-password-123");
  await repo.addMembership(adminId, huandaId, "admin");
  salesId = await repo.createUser("sales@internal.example", "Sales", "sales-password-123");
  await repo.addMembership(salesId, huandaId, "sales");
  fakeUserId = adminId;
  fakeBrandId = huandaId;
});

afterEach(() => vi.clearAllMocks());

describe("catalog links (0016)", () => {
  it("resolveCatalogUrl matches by industry tag, loosely", async () => {
    await repo.createCatalogLink({ brandId: huandaId, label: "Home Org", url: "https://example.com/home-org.pdf", industryTag: "home organization", isDefault: false });
    await repo.createCatalogLink({ brandId: huandaId, label: "Everything else", url: "https://example.com/general.pdf", industryTag: null, isDefault: true });

    expect(await resolveCatalogUrl(huandaId, "Home Organization Retailer")).toBe("https://example.com/home-org.pdf");
    expect(await resolveCatalogUrl(huandaId, "home-organization")).toBe("https://example.com/home-org.pdf");
  });

  it("falls back to the default catalog when nothing matches", async () => {
    expect(await resolveCatalogUrl(huandaId, "Industrial Machinery")).toBe("https://example.com/general.pdf");
    expect(await resolveCatalogUrl(huandaId, null)).toBe("https://example.com/general.pdf");
  });

  it("personalize() leaves {{catalog_url}} untouched when no catalog resolved - never fabricates", () => {
    const rendered = personalize("Catalog: {{catalog_url}}", {
      unsubscribeUrl: "https://example.com/unsub", catalogUrl: null,
    });
    expect(rendered).toBe("Catalog: {{catalog_url}}");
  });

  it("personalize() substitutes a resolved catalog URL", () => {
    const rendered = personalize("Catalog: {{catalog_url}}", {
      unsubscribeUrl: "https://example.com/unsub", catalogUrl: "https://example.com/home-org.pdf",
    });
    expect(rendered).toBe("Catalog: https://example.com/home-org.pdf");
  });

  it("is strictly brand-scoped - a catalog in one brand never resolves for another", async () => {
    expect(await resolveCatalogUrl(soleyId, "home organization")).toBeNull();
    const soleyLinks = await repo.listCatalogLinks(soleyId);
    expect(soleyLinks).toHaveLength(0);
  });

  it("only an admin can add or remove a catalog link", async () => {
    const { createCatalogLinkAction, deleteCatalogLinkAction } = await import("@/server/catalog-actions");

    fakeUserId = salesId;
    await expect(createCatalogLinkAction({ error: null }, formData({ label: "Nope", url: "https://example.com/x.pdf" })))
      .rejects.toThrow(/administrator role required/i);

    fakeUserId = adminId;
    const r = await createCatalogLinkAction({ error: null }, formData({ label: "Test", url: "https://example.com/t.pdf" }));
    expect(r.error).toBeNull();
    const id = r.link!.id;

    fakeUserId = salesId;
    await expect(deleteCatalogLinkAction(id)).rejects.toThrow(/administrator role required/i);

    fakeUserId = adminId;
    const del = await deleteCatalogLinkAction(id);
    expect(del.error).toBeNull();
    expect((await repo.listCatalogLinks(huandaId)).find((l) => l.id === id)).toBeUndefined();
  });
});
