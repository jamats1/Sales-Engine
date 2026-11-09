/**
 * Phase C integration tests against in-memory SQLite:
 * all five commercial-intelligence entities, composite FK enforcement,
 * idempotent signal ingestion, contact dedupe, email-verification invariant,
 * schema-upgrade of a pre-existing database, and preservation of
 * Sprint 0/1 behavior.
 */
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { createRequire } from "node:module";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { SqliteRepository } from "@/server/db/sqlite";
import { SQLITE_SCHEMA } from "@/server/db/schema-sqlite";
import { setRepositoryForTesting } from "@/server/db";
import { seedBrands } from "@/server/seed/brands";
import type { NewSignal } from "@/server/db/types";

process.env.DATABASE_DRIVER = "sqlite";
process.env.SQLITE_PATH = ":memory:";

let repo: SqliteRepository;
let soleyId: string;
let huandaId: string;
let companyId: string;   // linked to Soley
let companyId2: string;  // linked to Huanda
let sourceId: string;

beforeAll(async () => {
  repo = new SqliteRepository(":memory:");
  setRepositoryForTesting(repo);
  ({ soleyId, huandaId } = await seedBrands(repo));
  const c1 = await repo.insertCompany({
    canonicalName: "acme medical ea", displayName: "Acme Medical EA",
    normalizedDomain: "acme-medical.example", website: "https://acme-medical.example",
    countryCode: "KE", industry: "Medical equipment distribution",
    description: "Importer and distributor of hospital equipment in East Africa",
    buyerType: "importer", buyingSignal: "tender participation",
  });
  companyId = c1.id;
  await repo.upsertBrandCompany({
    brandId: soleyId, companyId, status: "new", fitScore: 70, confidence: 60,
    scoreExplanation: null, flags: [], notes: null,
  });
  const c2 = await repo.insertCompany({
    canonicalName: "nordic home retail", displayName: "Nordic Home Retail",
    normalizedDomain: "nordic-home.example", website: "https://nordic-home.example",
    countryCode: "SE", industry: "Homeware retail",
    description: "Retail chain selling home organization products",
    buyerType: "retail chain", buyingSignal: "private label expansion",
  });
  companyId2 = c2.id;
  await repo.upsertBrandCompany({
    brandId: huandaId, companyId: companyId2, status: "new", fitScore: 80, confidence: 70,
    scoreExplanation: null, flags: [], notes: null,
  });
  const src = await repo.insertSource({
    provider: "manual", sourceUrl: "https://example.com/tender-notice-1",
    title: "Tender notice", sourceType: "tender_portal", usageRights: null, jobId: null,
  });
  sourceId = src.id;
});

afterAll(() => repo.close());

describe("icp_segments", () => {
  it("creates, lists, gets, updates and deactivates segments", async () => {
    const seg = await repo.createIcpSegment({
      brandId: soleyId, name: "Medical importers EA", description: "East African medical importers",
      isActive: true, countries: ["KE", "UG"], industries: ["medical equipment"],
      subIndustries: [], companyTypes: ["importer", "distributor"], companySizes: [],
      buyerProfiles: ["procurement manager"], productCategories: [], exclusionCriteria: [],
      scoringWeights: null, createdBy: null,
    });
    expect(seg.id).toBeTruthy();

    const list = await repo.listIcpSegments(soleyId);
    expect(list.map((s) => s.name)).toContain("Medical importers EA");
    // brand isolation at repository level
    expect((await repo.listIcpSegments(huandaId)).map((s) => s.name)).not.toContain("Medical importers EA");

    const updated = await repo.updateIcpSegment(soleyId, seg.id, { countries: ["KE", "UG", "TZ"] });
    expect(updated!.countries).toEqual(["KE", "UG", "TZ"]);

    await repo.setIcpSegmentActive(soleyId, seg.id, false);
    expect((await repo.getIcpSegment(soleyId, seg.id))!.isActive).toBe(false);
    expect(await repo.listIcpSegments(soleyId)).toHaveLength(0); // default excludes inactive
    expect(await repo.listIcpSegments(soleyId, { includeInactive: true })).toHaveLength(1);
  });

  it("enforces unique segment names within a brand (not across brands)", async () => {
    await expect(repo.createIcpSegment({
      brandId: soleyId, name: "Medical importers EA", description: null, isActive: true,
      countries: [], industries: [], subIndustries: [], companyTypes: [], companySizes: [],
      buyerProfiles: [], productCategories: [], exclusionCriteria: [], scoringWeights: null, createdBy: null,
    })).rejects.toThrow();
    // same name under the other brand is fine
    const other = await repo.createIcpSegment({
      brandId: huandaId, name: "Medical importers EA", description: null, isActive: true,
      countries: [], industries: [], subIndustries: [], companyTypes: [], companySizes: [],
      buyerProfiles: [], productCategories: [], exclusionCriteria: [], scoringWeights: null, createdBy: null,
    });
    expect(other.brandId).toBe(huandaId);
  });
});

describe("account_profiles", () => {
  it("upserts one profile per brand-company, unknowns stay null", async () => {
    const p = await repo.upsertAccountProfile({
      brandId: soleyId, companyId, businessModel: "Importer/distributor",
      purchasingRelevance: "Buys hospital equipment containers quarterly",
      documentedProjects: [{ title: "Kenyatta hospital supply", url: "https://example.com/proj", date: "2025-06", note: null }],
      expansionActivity: null, procurementActivity: null, sourcingInfo: null, competitorInfo: null,
      confidence: "medium", researchedAt: "2026-11-01T00:00:00.000Z",
      dataFreshnessAt: "2026-11-01T00:00:00.000Z", researchedBy: null,
    });
    expect(p.expansionActivity).toBeNull(); // unknown stays unknown
    const again = await repo.upsertAccountProfile({
      ...p, businessModel: "Importer/distributor (updated)",
    });
    expect(again.businessModel).toBe("Importer/distributor (updated)");
    const { total } = await repo.listAccountProfiles(soleyId);
    expect(total).toBe(1); // still one profile — upsert, not insert
  });

  it("rejects a profile for a non-existent brand-company pair (composite FK)", async () => {
    await expect(repo.upsertAccountProfile({
      brandId: soleyId, companyId: companyId2, // companyId2 belongs to Huanda only
      businessModel: "x", purchasingRelevance: null, documentedProjects: [],
      expansionActivity: null, procurementActivity: null, sourcingInfo: null, competitorInfo: null,
      confidence: null, researchedAt: null, dataFreshnessAt: null, researchedBy: null,
    })).rejects.toThrow();
  });
});

describe("signals", () => {
  const baseSignal = (): NewSignal => ({
    brandId: soleyId, companyId, icpSegmentId: null,
    category: "government_tender", description: "Ministry tender for hospital beds",
    sourceId: sourceId, publishedAt: "2026-10-15T00:00:00.000Z",
    confidence: "high", commercialRelevance: "Direct procurement of Soley categories",
    recommendedAction: "Prepare tender response", expiresAt: null,
  });

  it("creates a signal and ingests idempotently", async () => {
    const first = await repo.createSignal(baseSignal());
    expect(first.created).toBe(true);
    expect(first.signal.status).toBe("active");
    const dupe = await repo.createSignal(baseSignal());
    expect(dupe.created).toBe(false);
    expect(dupe.signal.id).toBe(first.signal.id);
  });

  it("requires a source (NOT NULL) and a valid category", async () => {
    await expect(repo.createSignal({ ...baseSignal(), sourceId: null as unknown as string })).rejects.toThrow();
    await expect(repo.createSignal({ ...baseSignal(), sourceId: sourceId, category: "industry_membership" as never }))
      .rejects.toThrow();
  });

  it("expires stale signals and preserves publication dates", async () => {
    const stale = await repo.createSignal({
      ...baseSignal(), category: "equipment_replacement",
      description: "Old equipment replacement notice",
      expiresAt: "2020-01-01T00:00:00.000Z",
    });
    expect(stale.created).toBe(true);
    const expired = await repo.expireStaleSignals();
    expect(expired).toBe(1);
    const { items } = await repo.listSignals(soleyId, { status: "expired" });
    expect(items).toHaveLength(1);
    expect(items[0]!.publishedAt).toContain("2026-10-15"); // publication date preserved on expiry
    const active = await repo.listSignals(soleyId, { status: "active" });
    expect(active.total).toBe(1); // the tender signal stays active (no expiry)
    expect(active.items[0]!.publishedAt).toContain("2026-10-15");
    expect(active.items[0]!.sourceUrl).toBe("https://example.com/tender-notice-1");
    expect(active.items[0]!.companyName).toBe("Acme Medical EA");
  });
});

describe("contacts", () => {
  it("creates a contact, dedupes on normalized name within brand/company", async () => {
    const c = await repo.createContact({
      brandId: soleyId, companyId, fullName: "Amina  Korir", role: "Procurement Manager",
      department: "Procurement", profileUrl: "https://linkedin.example/amina",
      email: "amina@acme-medical.example", emailStatus: "found", emailSourceId: sourceId,
      verificationProvider: null, verifiedAt: null, influence: "decision-maker",
      confidence: "medium", sourceId, reviewStatus: "pending",
    });
    expect(c.reviewStatus).toBe("pending"); // never auto-approved
    // Same person, different spacing/case → duplicate rejected
    await expect(repo.createContact({
      brandId: soleyId, companyId, fullName: "amina korir", role: null, department: null,
      profileUrl: null, email: null, emailStatus: "unknown", emailSourceId: null,
      verificationProvider: null, verifiedAt: null, influence: null, confidence: null,
      sourceId, reviewStatus: "pending",
    })).rejects.toThrow();
    // Same person under the OTHER brand/company is a different record — allowed
    const other = await repo.createContact({
      brandId: huandaId, companyId: companyId2, fullName: "Amina Korir", role: null,
      department: null, profileUrl: null, email: null, emailStatus: "unknown", emailSourceId: null,
      verificationProvider: null, verifiedAt: null, influence: null, confidence: null,
      sourceId, reviewStatus: "pending",
    });
    expect(other.id).toBeTruthy();
  });

  it("refuses to mark an email verified without a verifier response", async () => {
    await expect(repo.createContact({
      brandId: soleyId, companyId, fullName: "Bad Verify", role: null, department: null,
      profileUrl: null, email: "x@example.com", emailStatus: "verified", emailSourceId: null,
      verificationProvider: null, verifiedAt: null, influence: null, confidence: null,
      sourceId, reviewStatus: "pending",
    })).rejects.toThrow(/verified/);
    const { items } = await repo.listContacts(soleyId, { companyId });
    const amina = items.find((c) => c.fullName === "Amina Korir")!; // stored whitespace-normalized
    await expect(repo.updateContact(soleyId, amina.id, { emailStatus: "verified" })).rejects.toThrow(/verified/);
    const ok = await repo.updateContact(soleyId, amina.id, {
      emailStatus: "verified", verificationProvider: "test-verifier", verifiedAt: "2026-11-09T00:00:00.000Z",
    });
    expect(ok!.emailStatus).toBe("verified");
  });

  it("approve/reject flows through the review queue with audit", async () => {
    const { items } = await repo.listContacts(soleyId, { reviewStatus: "pending" });
    const ids = items.map((c) => c.id);
    expect(ids.length).toBeGreaterThan(0);
    const n = await repo.setContactReviewStatus(soleyId, ids, "approved", null);
    expect(n).toBe(ids.length);
    expect((await repo.listContacts(soleyId, { reviewStatus: "pending" })).total).toBe(0);
    expect((await repo.listContacts(soleyId, { reviewStatus: "approved" })).total).toBe(ids.length);
  });
});

describe("qualification_scores", () => {
  it("records history and returns the latest first", async () => {
    await repo.recordQualificationScore({
      brandId: soleyId, companyId, icpSegmentId: null,
      icpFit: 80, productRelevance: 50, buyingIntent: null, contactQuality: null,
      evidenceConfidence: 60, commercialPotential: null, composite: 63,
      explanations: { missingDimensions: ["buyingIntent", "contactQuality", "commercialPotential"] },
      model: "fit-1.1.0", scoringVersion: "fit-1.1.0", computedAt: "2026-11-01T00:00:00.000Z",
    });
    const second = await repo.recordQualificationScore({
      brandId: soleyId, companyId, icpSegmentId: null,
      icpFit: 85, productRelevance: 55, buyingIntent: null, contactQuality: null,
      evidenceConfidence: 70, commercialPotential: null, composite: 70,
      explanations: {}, model: "fit-1.1.0", scoringVersion: "fit-1.1.0",
      computedAt: "2026-11-09T00:00:00.000Z",
    });
    const latest = await repo.getLatestQualificationScore(soleyId, companyId);
    expect(latest!.id).toBe(second.id);
    expect(latest!.icpFit).toBe(85);
    expect(latest!.buyingIntent).toBeNull(); // null = not assessed, preserved
    const history = await repo.listQualificationScores(soleyId, companyId);
    expect(history).toHaveLength(2);
    expect(history[0]!.computedAt > history[1]!.computedAt).toBe(true);
  });

  it("enforces 0–100 bounds at the database layer", async () => {
    await expect(repo.recordQualificationScore({
      brandId: soleyId, companyId, icpSegmentId: null,
      icpFit: 120, productRelevance: null, buyingIntent: null, contactQuality: null,
      evidenceConfidence: null, commercialPotential: null, composite: null,
      explanations: {}, model: "manual", scoringVersion: "manual-1",
    })).rejects.toThrow();
  });
});

describe("schema upgrade of an existing database", () => {
  const dir = mkdtempSync(path.join(tmpdir(), "sales-engine-mig-"));
  const dbPath = path.join(dir, "existing.db");
  afterAll(() => rmSync(dir, { recursive: true, force: true }));

  it("applies 0002 additively and preserves pre-existing rows", () => {
    // Simulate a Sprint 0/1-era database: baseline schema only, one brand row.
    const { DatabaseSync } = createRequire(import.meta.url)("node:sqlite") as typeof import("node:sqlite");
    const legacy = new DatabaseSync(dbPath);
    legacy.exec(SQLITE_SCHEMA);
    legacy.prepare(
      "INSERT INTO brands (id, slug, name, domain, active, target_config, scoring_config) VALUES (?, ?, ?, ?, 1, '{}', '{}')",
    ).run("b-legacy", "legacy-brand", "Legacy Brand", "legacy.example");
    legacy.close();

    // Opening with the current driver must apply 0002 without touching data.
    const upgraded = new SqliteRepository(dbPath);
    const tables = (upgraded as unknown as { db: InstanceType<typeof DatabaseSync> }).db
      .prepare("SELECT name FROM sqlite_master WHERE type='table' ORDER BY name").all() as { name: string }[];
    const names = tables.map((t) => t.name);
    for (const t of ["icp_segments", "account_profiles", "signals", "contacts", "qualification_scores", "schema_migrations"]) {
      expect(names).toContain(t);
    }
    const brand = (upgraded as unknown as { db: InstanceType<typeof DatabaseSync> }).db
      .prepare("SELECT slug FROM brands WHERE id = 'b-legacy'").get() as { slug: string };
    expect(brand.slug).toBe("legacy-brand");
    // Re-opening is a no-op (migrations recorded).
    upgraded.close();
    const reopened = new SqliteRepository(dbPath);
    reopened.close();
  });
});
