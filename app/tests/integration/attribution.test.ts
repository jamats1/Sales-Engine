/**
 * Phase 1A integration tests: email-domain attribution in the enrichment
 * pipeline. For one host company, a provider yields three email kinds:
 *   same      → attached cleanly to the host company
 *   group     → attached but flagged `group_domain_uncertain`, confidence low
 *   unrelated → NEVER attached to the host; reassigned to a research-candidate
 *               company for the real domain owner, with evidence + audit trail
 * Also verifies reruns produce duplicates, not new rows.
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { SqliteRepository } from "@/server/db/sqlite";
import { setRepositoryForTesting } from "@/server/db";
import { seedBrands } from "@/server/seed/brands";
import { runContactEnrichment } from "@/server/contacts/router";
import type { ContactProvider } from "@/server/contacts/types";
import type { Brand } from "@/server/db/types";

process.env.DATABASE_DRIVER = "sqlite";
process.env.SQLITE_PATH = ":memory:";

let repo: SqliteRepository;
let soley: Brand;
let hostCompanyId: string;

function attributionProvider(companyId: string): ContactProvider {
  const cand = (fullName: string, email: string) => ({
    fullName, role: "Manager", department: null, profileUrl: null,
    email, emailKind: "discovered" as const, phone: null,
    confidence: "medium" as const,
    evidenceUrl: "https://acme-attribution.example/contact",
    evidenceTitle: "Contact page", excerpt: `mail to ${email}`,
  });
  return {
    name: "team_page", label: "Team page", costTier: "free",
    isConfigured: () => true, setupHint: () => null,
    discoverContacts: async (ctx) => ctx.company.companyId !== companyId ? [] : [
      cand("Same Domain", "sales@acme-attribution.example"),
      cand("Group Cousin", "info@acme-attribution-group.example"),
      cand("Third Party", "enquiries@unrelated-supplier.example"),
    ],
  };
}

beforeAll(async () => {
  repo = new SqliteRepository(":memory:");
  setRepositoryForTesting(repo);
  const ids = await seedBrands(repo);
  soley = (await repo.getBrand(ids.soleyId))!;
  const c = await repo.insertCompany({
    canonicalName: "acme attribution", displayName: "Acme Attribution",
    normalizedDomain: "acme-attribution.example", website: "https://acme-attribution.example",
    countryCode: "KE", industry: null, description: null, buyerType: null, buyingSignal: null,
  });
  hostCompanyId = c.id;
  await repo.upsertBrandCompany({
    brandId: soley.id, companyId: c.id, status: "new", fitScore: 60, confidence: 60,
    scoreExplanation: null, flags: [], notes: null,
  });
});

afterAll(() => repo.close());

describe("email-domain attribution", () => {
  it("attaches same-domain emails cleanly", async () => {
    const summary = await runContactEnrichment(repo, soley, {
      companyLimit: 5, cooldownDays: 0,
      providers: [attributionProvider(hostCompanyId)],
    });
    expect(summary.errors).toBe(0);
    expect(summary.contactsCreated).toBe(2); // same + group
    expect(summary.reassigned).toBe(1);      // unrelated

    const host = await repo.listContacts(soley.id, { companyId: hostCompanyId });
    const same = host.items.find((c) => c.email === "sales@acme-attribution.example")!;
    expect(same.flags).toEqual([]);
    expect(same.confidence).toBe("medium");
    expect(same.reviewStatus).toBe("pending");
    expect(same.emailStatus).toBe("found");
  });

  it("attaches group-domain emails with an uncertainty flag and low confidence", async () => {
    const host = await repo.listContacts(soley.id, { companyId: hostCompanyId });
    const group = host.items.find((c) => c.email === "info@acme-attribution-group.example")!;
    expect(group.companyId).toBe(hostCompanyId);
    expect(group.flags).toContain("group_domain_uncertain");
    expect(group.confidence).toBe("low");
  });

  it("reassigns unrelated-domain emails to the real domain owner", async () => {
    const owner = await repo.findCompanyByDomain("unrelated-supplier.example");
    expect(owner).toBeTruthy();
    expect(owner!.id).not.toBe(hostCompanyId);

    // Owner company is a needs_review research candidate, clearly flagged.
    const bc = await repo.getBrandCompany(soley.id, owner!.id);
    expect(bc!.status).toBe("needs_review");
    expect(bc!.flags).toContain("third_party_email_domain");

    // The contact lives under the owner, NOT the host.
    const host = await repo.listContacts(soley.id, { companyId: hostCompanyId });
    expect(host.items.find((c) => c.email === "enquiries@unrelated-supplier.example")).toBeUndefined();
    const ownerContacts = await repo.listContacts(soley.id, { companyId: owner!.id });
    const third = ownerContacts.items.find((c) => c.email === "enquiries@unrelated-supplier.example")!;
    expect(third.flags).toContain("third_party_domain_reassigned");
    expect(third.confidence).toBe("low");

    // Evidence is preserved with the ORIGINAL page as its source.
    const detail = await repo.getCompanyDetail(soley.id, owner!.id);
    const claim = detail!.evidence.find((e) => e.claimType === "third_party_email_domain")!;
    expect(claim.claimText).toContain("unrelated-supplier.example");
    expect(claim.sourceUrl).toBe("https://acme-attribution.example/contact");
  });

  it("records an audit event for the reassignment", async () => {
    const owner = (await repo.findCompanyByDomain("unrelated-supplier.example"))!;
    const detail = await repo.getCompanyDetail(soley.id, owner.id);
    const reassign = detail!.history.find((e) => e.action === "attribution_reassign")!;
    expect(reassign).toBeTruthy();
    expect((reassign.metadata as { email?: string }).email).toBe("enquiries@unrelated-supplier.example");
    expect((reassign.metadata as { fromCompany?: string }).fromCompany).toBe(hostCompanyId);
  });

  it("a rerun creates duplicates, not new contacts", async () => {
    const summary = await runContactEnrichment(repo, soley, {
      companyLimit: 5, cooldownDays: 0,
      providers: [attributionProvider(hostCompanyId)],
    });
    expect(summary.contactsCreated).toBe(0);
    expect(summary.reassigned).toBe(0);
    expect(summary.duplicates).toBe(3);
  });
});
