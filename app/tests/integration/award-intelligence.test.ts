/**
 * Stage 3a integration tests (in-memory SQLite):
 *  - award ingestion: 3 identity tiers, multi-winner, multi-lot, multi-notice
 *  - triple-rerun idempotency (zero duplicates)
 *  - winner resolution: domain match / name match / create / unresolved
 *  - research task dedupe; tender_winner role with evidence
 *  - product requirements: demand classes, rerun-safe, null values preserved
 *  - buyer-authority persistence + DB CHECK enforcement
 *  - product categories seeded
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { SqliteRepository } from "@/server/db/sqlite";
import { setRepositoryForTesting } from "@/server/db";
import { seedBrands } from "@/server/seed/brands";
import { ingestAwardNotice, recordProductRequirement, type AwardNoticeInput } from "@/server/awards/ingest";
import type { Brand } from "@/server/db/types";

process.env.DATABASE_DRIVER = "sqlite";
process.env.SQLITE_PATH = ":memory:";

let repo: SqliteRepository;
let soley: Brand;
let huanda: Brand;
let sourceId: string;
let otherSourceId: string;

const NOTICE: AwardNoticeInput = {
  portal: "etenders_za",
  portalAwardId: "AWD-2026-001",
  title: "Supply and Delivery of Water Pumps",
  institution: "Department of Water and Sanitation",
  countryCode: "ZA",
  totalValue: 4500000, currency: "ZAR", publishedAt: "2026-10-15",
  sourceId: "", // filled in beforeAll
  lots: [
    { lotNumber: "1", title: "Borehole pumps", winnerNameRaw: "AquaFlow Engineering (Pty) Ltd", lotValue: 2500000, currency: "ZAR" },
    { lotNumber: "2", title: "Centrifugal pumps", winnerNameRaw: "AquaFlow Engineering (Pty) Ltd", lotValue: 2000000, currency: "ZAR" },
  ],
};

beforeAll(async () => {
  repo = new SqliteRepository(":memory:");
  setRepositoryForTesting(repo);
  const ids = await seedBrands(repo);
  soley = (await repo.getBrand(ids.soleyId))!;
  huanda = (await repo.getBrand(ids.huandaId))!;
  const src = await repo.insertSource({
    provider: "etenders_za", sourceUrl: "https://www.etenders.gov.za/award/1",
    title: "Award notice AWD-2026-001", sourceType: "award_notice", usageRights: null, jobId: null,
  });
  sourceId = src.id;
  const other = await repo.insertSource({
    provider: "manual", sourceUrl: "https://example.com/duplicate-notice",
    title: "Same notice via another source", sourceType: "award_notice", usageRights: null, jobId: null,
  });
  otherSourceId = other.id;
  NOTICE.sourceId = sourceId;
});

afterAll(() => repo.close());

describe("award ingestion: identity tiers, multi-lot, idempotency", () => {
  it("ingests a multi-lot notice; distinct lots do not collapse", async () => {
    const result = await ingestAwardNotice(repo, NOTICE);
    expect(result.awardCreated).toBe(true);
    expect(result.award.identityKey).toBe("p:awd-2026-001"); // tier 1
    expect(result.lots).toHaveLength(2);
    expect(new Set(result.lots.map((l) => l.lot.id)).size).toBe(2); // two distinct lot rows
    // Same winner name for both lots → ONE company, both lots resolved to it.
    // Lot 1 creates the company; lot 2 then matches it by canonical name.
    const companyIds = new Set(result.lots.map((l) => l.lot.winnerCompanyId));
    expect(companyIds.size).toBe(1);
    expect([...companyIds][0]).not.toBeNull();
    expect(new Set(result.lots.map((l) => l.resolution)))
      .toEqual(new Set(["created_company", "existing_name"]));
    // Research tasks enqueued per lot
    expect(result.researchTasksEnqueued).toBe(2);
    // tender_winner role recorded with evidence
    const roles = await repo.listCompanyRoles([...companyIds][0]!);
    expect(roles.some((r) => r.role === "tender_winner" && r.sourceId === sourceId)).toBe(true);
  });

  it("triple re-ingestion produces zero duplicates — even from a different source", async () => {
    await ingestAwardNotice(repo, NOTICE);
    await ingestAwardNotice(repo, { ...NOTICE, sourceId: otherSourceId }); // new source row, same notice
    const third = await ingestAwardNotice(repo, NOTICE);
    expect(third.awardCreated).toBe(false);
    expect(third.researchTasksEnqueued).toBe(0); // tasks dedupe per lot
    const awards = await repo.listContractAwards({});
    expect(awards.filter((a) => a.portal === "etenders_za")).toHaveLength(1);
    const lots = await repo.listAwardLots({ awardId: third.award.id });
    expect(lots).toHaveLength(2);
    // Winner resolution survived reruns (driver never un-resolves)
    expect(lots.every((l) => l.winnerCompanyId !== null && l.winnerResolvedAt !== null)).toBe(true);
  });

  it("tier 2: same ref+institution dedupes without a portal id", async () => {
    const notice: AwardNoticeInput = {
      ...NOTICE, portalAwardId: null, noticeRef: "SCM/2026/77",
      title: "Different title does not matter for tier 2",
      lots: [],
    };
    const a = await ingestAwardNotice(repo, notice);
    const b = await ingestAwardNotice(repo, { ...notice, sourceId: otherSourceId });
    expect(b.awardCreated).toBe(false);
    expect(b.award.id).toBe(a.award.id);
  });

  it("tier 3: fallback key dedupes identical notices, separates distinct ones", async () => {
    const base: AwardNoticeInput = {
      ...NOTICE, portalAwardId: null, noticeRef: null,
      title: "Supply of Transformers", institution: "Eskom", publishedAt: "2026-09-01",
      lots: [],
    };
    const a = await ingestAwardNotice(repo, base);
    const b = await ingestAwardNotice(repo, { ...base, sourceId: otherSourceId });
    expect(b.award.id).toBe(a.award.id);
    expect(b.awardCreated).toBe(false);
    const c = await ingestAwardNotice(repo, { ...base, publishedAt: "2026-09-02" });
    expect(c.awardCreated).toBe(true);
    expect(c.award.id).not.toBe(a.award.id);
  });

  it("multi-winner notice: two winners resolve to two distinct companies", async () => {
    const result = await ingestAwardNotice(repo, {
      portal: "tenders_ke", portalAwardId: "KE-AWD-9",
      title: "Road Maintenance Framework", institution: "KeNHA", countryCode: "KE",
      sourceId,
      lots: [
        { lotNumber: null, winnerNameRaw: "BuildWell Contractors Ltd" },
        { lotNumber: null, winnerNameRaw: "EastAfrica Civil Works" },
      ],
    });
    const winners = new Set(result.lots.map((l) => l.lot.winnerCompanyId));
    expect(winners.size).toBe(2);
    expect([...winners].every(Boolean)).toBe(true);
  });

  it("unpublished winners stay unresolved — never guessed", async () => {
    const result = await ingestAwardNotice(repo, {
      portal: "ungm", portalAwardId: "UNGM-AWD-1",
      title: "IT Equipment", institution: "UNDP", countryCode: "XX",
      sourceId,
      lots: [{ lotNumber: null, title: "Laptops" }],
    });
    expect(result.lots[0]!.lot.winnerCompanyId).toBeNull();
    expect(result.lots[0]!.resolution).toBe("unresolved");
    expect(result.researchTasksEnqueued).toBe(0); // no research on unknown winner
    const unresolved = await repo.listAwardLots({ unresolvedOnly: true });
    expect(unresolved.some((l) => l.id === result.lots[0]!.lot.id)).toBe(true);
  });
});

describe("winner resolution dedupe against the existing registry", () => {
  it("matches an existing company by embedded domain — no duplicate created", async () => {
    const existing = await repo.insertCompany({
      canonicalName: "delta pumps", displayName: "Delta Pumps",
      normalizedDomain: "deltapumps.co.za", website: "https://deltapumps.co.za",
      countryCode: "ZA", industry: "industrial", description: null,
      buyerType: null, buyingSignal: null,
    });
    const before = await repo.listAwardLots({});
    const result = await ingestAwardNotice(repo, {
      portal: "etenders_za", portalAwardId: "AWD-2026-002",
      title: "Pump Maintenance", institution: "Rand Water", countryCode: "ZA",
      sourceId,
      lots: [{ lotNumber: null, winnerNameRaw: "Delta Pumps (deltapumps.co.za)" }],
    });
    expect(result.lots[0]!.resolution).toBe("existing_domain");
    expect(result.lots[0]!.lot.winnerCompanyId).toBe(existing.id);
    void before;
  });

  it("matches by canonical name + country when no domain is known", async () => {
    const result = await ingestAwardNotice(repo, {
      portal: "etenders_za", portalAwardId: "AWD-2026-003",
      title: "Pump Spares", institution: "Rand Water", countryCode: "ZA",
      sourceId,
      lots: [{ lotNumber: null, winnerNameRaw: "Delta Pumps (Pty) Ltd" }],
    });
    expect(result.lots[0]!.resolution).toBe("existing_name");
  });
});

describe("review fixes: winner roles, failure visibility, unnumbered lots", () => {
  it("FIX 1: existing company matched by domain ALSO gets tender_winner role (idempotent)", async () => {
    const existing = await repo.insertCompany({
      canonicalName: "omega valves", displayName: "Omega Valves",
      normalizedDomain: "omegavalves.co.za", website: "https://omegavalves.co.za",
      countryCode: "ZA", industry: null, description: null,
      buyerType: null, buyingSignal: null,
    });
    const notice: AwardNoticeInput = {
      portal: "etenders_za", portalAwardId: "AWD-2026-101",
      title: "Valve Supply", institution: "Umgeni Water", countryCode: "ZA",
      sourceId,
      lots: [{ lotNumber: "1", title: "Gate valves", winnerNameRaw: "Omega Valves (omegavalves.co.za)" }],
    };
    const first = await ingestAwardNotice(repo, notice);
    expect(first.lots[0]!.resolution).toBe("existing_domain");
    const rolesAfterFirst = await repo.listCompanyRoles(existing.id);
    expect(rolesAfterFirst.filter((r) => r.role === "tender_winner")).toHaveLength(1);
    // Rerun: still exactly one role row — upsert is idempotent on (company, role, source).
    await ingestAwardNotice(repo, notice);
    const rolesAfterRerun = await repo.listCompanyRoles(existing.id);
    expect(rolesAfterRerun.filter((r) => r.role === "tender_winner")).toHaveLength(1);
  });

  it("FIX 1: existing company matched by canonical name ALSO gets tender_winner role", async () => {
    const existing = await repo.insertCompany({
      canonicalName: "sigma steelworks", displayName: "Sigma Steelworks",
      normalizedDomain: null, website: null,
      countryCode: "ZA", industry: null, description: null,
      buyerType: null, buyingSignal: null,
    });
    const result = await ingestAwardNotice(repo, {
      portal: "etenders_za", portalAwardId: "AWD-2026-102",
      title: "Structural Steel", institution: "Transnet", countryCode: "ZA",
      sourceId,
      lots: [{ lotNumber: "1", title: "Beams", winnerNameRaw: "Sigma Steelworks (Pty) Ltd" }],
    });
    expect(result.lots[0]!.resolution).toBe("existing_name");
    const roles = await repo.listCompanyRoles(existing.id);
    expect(roles.some((r) => r.role === "tender_winner" && r.sourceId === sourceId)).toBe(true);
  });

  it("FIX 2: garbage winner name is legitimately unresolved — no throw, no company created", async () => {
    const companiesBefore = await repo.countCompanies(); // global registry size
    const result = await ingestAwardNotice(repo, {
      portal: "ungm", portalAwardId: "UNGM-AWD-2",
      title: "Office Supplies", institution: "UNDP", countryCode: "XX",
      sourceId,
      lots: [{ lotNumber: null, title: "Stationery", winnerNameRaw: "!!!" }],
    });
    expect(result.lots[0]!.resolution).toBe("unresolved");
    expect(result.lots[0]!.lot.winnerCompanyId).toBeNull();
    expect(await repo.countCompanies()).toBe(companiesBefore); // no junk company row
  });

  it("FIX 2: database / infrastructure failures propagate — never swallowed into 'unresolved'", async () => {
    const failing = new Proxy(repo, {
      get(target, prop, recv) {
        if (prop === "findCompanyByNameCountry") {
          return async () => { throw new Error("simulated DB outage"); };
        }
        return Reflect.get(target, prop, recv);
      },
    });
    await expect(
      ingestAwardNotice(failing as unknown as SqliteRepository, {
        portal: "etenders_za", portalAwardId: "AWD-2026-103",
        title: "Fencing", institution: "SANRAL", countryCode: "ZA",
        sourceId,
        lots: [{ lotNumber: "1", winnerNameRaw: "Fence Masters" }],
      }),
    ).rejects.toThrow("simulated DB outage");
  });

  it("FIX 3: same winner across multiple UNNUMBERED lots → distinct rows; rerun dedupes", async () => {
    const notice: AwardNoticeInput = {
      portal: "tenders_ke", portalAwardId: "KE-AWD-77",
      title: "County Water Programme", institution: "County Government", countryCode: "KE",
      sourceId,
      lots: [
        { lotNumber: null, title: "Borehole drilling", winnerNameRaw: "HydroDrill EA Ltd" },
        { lotNumber: null, title: "Pump installation", winnerNameRaw: "HydroDrill EA Ltd" },
        { lotNumber: null, scope: "Northern districts maintenance", winnerNameRaw: "HydroDrill EA Ltd" },
      ],
    };
    const first = await ingestAwardNotice(repo, notice);
    expect(first.lots).toHaveLength(3);
    expect(new Set(first.lots.map((l) => l.lot.id)).size).toBe(3); // 3 distinct lot rows
    const companyIds = new Set(first.lots.map((l) => l.lot.winnerCompanyId));
    expect(companyIds.size).toBe(1); // all resolved to ONE company
    // Rerun: no new rows, no duplicate roles.
    await ingestAwardNotice(repo, notice);
    const lots = await repo.listAwardLots({ awardId: first.award.id });
    expect(lots).toHaveLength(3);
    const roles = await repo.listCompanyRoles([...companyIds][0]!);
    expect(roles.filter((r) => r.role === "tender_winner")).toHaveLength(1);
  });

  it("EDGE CASE: unnumbered lots with NO title and NO scope are indistinguishable — documented limitation", async () => {
    // When the portal publishes neither lot numbers nor any descriptive
    // text, two same-winner lots carry zero distinguishing information.
    // We cannot invent identity, so they dedupe onto ONE row (safe
    // direction: no duplicates) — genuinely distinct content-free lots
    // cannot be separated without an official lot identifier.
    const notice: AwardNoticeInput = {
      portal: "tenders_ng", portalAwardId: "NG-AWD-5",
      title: "General Supplies", institution: "State Ministry", countryCode: "NG",
      sourceId,
      lots: [
        { lotNumber: null, winnerNameRaw: "Lagos General Trading" },
        { lotNumber: null, winnerNameRaw: "Lagos General Trading" },
      ],
    };
    const result = await ingestAwardNotice(repo, notice);
    expect(result.lots).toHaveLength(2); // two input lots processed
    const stored = await repo.listAwardLots({ awardId: result.award.id });
    expect(stored).toHaveLength(1); // but they collapse to one row — documented
    expect(result.lots[0]!.lot.id).toBe(result.lots[1]!.lot.id);
  });
});

describe("product requirements and categories", () => {
  it("seeds all 12 configurable product categories", async () => {
    const cats = await repo.listProductCategories();
    expect(cats).toHaveLength(12);
    expect(cats.map((c) => c.slug)).toContain("pharmaceuticals-healthcare"); // ordinary category, not a module
    expect(cats.find((c) => c.slug === "furniture-homeware")!.brandRelevance["huanda-shop"]).toBeTruthy();
    expect(cats.find((c) => c.slug === "industrial-machinery")!.brandRelevance["soley-b2b"]).toBeTruthy();
  });

  it("records requirements with demand classes; rerun dedupes; nulls preserved", async () => {
    const buyer = (await repo.listAwardLots({})).find((l) => l.winnerCompanyId)!;
    const input = {
      buyerCompanyId: buyer.winnerCompanyId!, awardLotId: buyer.id,
      categorySlug: "industrial-machinery",
      description: "Borehole pumps for the DWS contract",
      demandClass: "publicly_announced" as const,
      sourceId,
    };
    const first = await recordProductRequirement(repo, input);
    expect(first.created).toBe(true);
    expect(first.requirement.quantity).toBeNull();      // never invented
    expect(first.requirement.targetPrice).toBeNull();
    const second = await recordProductRequirement(repo, input);
    expect(second.created).toBe(false);
    expect(second.requirement.id).toBe(first.requirement.id);

    // confirmed requires evidence — recorded only with its own source
    const confirmed = await recordProductRequirement(repo, {
      ...input, awardLotId: null, description: "Direct RFQ for 12 centrifugal pumps",
      quantity: 12, unit: "units", demandClass: "confirmed",
    });
    expect(confirmed.created).toBe(true);
    const list = await repo.listProductRequirements({ buyerCompanyId: buyer.winnerCompanyId! });
    expect(list).toHaveLength(2);
    expect(list.map((r) => r.demandClass).sort()).toEqual(["confirmed", "publicly_announced"]);
  });
});

describe("buyer authority: persistence + DB enforcement", () => {
  it("classifies and persists authority on a contact; human verification recorded", async () => {
    const company = await repo.insertCompany({
      canonicalName: "buyer authority test co", displayName: "BAT Co",
      normalizedDomain: null, website: null, countryCode: "ZA",
      industry: null, description: null, buyerType: null, buyingSignal: null,
    });
    await repo.upsertBrandCompany({
      brandId: soley.id, companyId: company.id, status: "new",
      fitScore: null, confidence: null, scoreExplanation: null, flags: [], notes: null,
    });
    const contact = await repo.createContact({
      brandId: soley.id, companyId: company.id,
      fullName: "Jane Dube", role: null, department: null, profileUrl: null,
      email: "j.dube@bat.co.za", emailStatus: "found", emailSourceId: null,
      verificationProvider: null, verifiedAt: null, influence: null, confidence: null,
      sourceId, reviewStatus: "pending",
    });
    await repo.setContactAuthority(soley.id, contact.id, {
      publishedTitle: "Procurement Manager",
      authorityClass: "decision_maker",
      authorityConfidence: "medium",
      authoritySourceId: sourceId,
      authorityClassifiedAt: new Date().toISOString(),
    });
    await repo.verifyContactAuthority(soley.id, contact.id, new Date().toISOString());
    const updated = (await repo.listContacts(soley.id, { limit: 50, offset: 0 })).items
      .find((c) => c.id === contact.id)!;
    expect(updated.authorityClass).toBe("decision_maker");
    expect(updated.publishedTitle).toBe("Procurement Manager");
    expect(updated.authoritySourceId).toBe(sourceId);
    expect(updated.authorityVerifiedAt).toBeTruthy();
  });

  it("DB CHECK: classification without evidence source is rejected", async () => {
    const raw = (repo as unknown as { db: { prepare: (s: string) => { run: (...a: unknown[]) => unknown } } }).db;
    const someContact = (await repo.listContacts(soley.id, { limit: 1, offset: 0 })).items[0]!;
    expect(() =>
      raw.prepare(
        "UPDATE contacts SET authority_class = 'influencer', authority_source_id = NULL, authority_classified_at = NULL WHERE id = ?",
      ).run(someContact.id),
    ).toThrow(); // contacts_authority_needs_evidence
  });

  it("DB CHECK: decision_maker without a published title is rejected", async () => {
    const raw = (repo as unknown as { db: { prepare: (s: string) => { run: (...a: unknown[]) => unknown } } }).db;
    const someContact = (await repo.listContacts(soley.id, { limit: 1, offset: 0 })).items[0]!;
    expect(() =>
      raw.prepare(
        "UPDATE contacts SET authority_class = 'decision_maker', published_title = NULL, authority_source_id = ?, authority_classified_at = ? WHERE id = ?",
      ).run(sourceId, new Date().toISOString(), someContact.id),
    ).toThrow(); // contacts_dm_needs_title
  });

  it("existing contacts are untouched: authority columns default to null", async () => {
    // contacts created before migration 0008 semantics — all new columns null
    const contacts = (await repo.listContacts(huanda.id, { limit: 50, offset: 0 })).items;
    for (const c of contacts) {
      expect(c.authorityClass).toBeNull();
      expect(c.authoritySourceId).toBeNull();
      expect(c.publishedTitle).toBeNull();
    }
  });
});
