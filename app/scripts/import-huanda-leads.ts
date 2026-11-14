/**
 * One-time import: "Huanda Leads.xlsx" (previous application export) into the
 * existing AI Sales platform — Huanda Shop workspace only.
 *
 * Usage:
 *   1. python3 (xlsx → /tmp/huanda_leads.json)  # extraction documented in repo history
 *   2. npx tsx scripts/import-huanda-leads.ts /tmp/huanda_leads.json
 *
 * Guarantees:
 *   - Idempotent: existing contacts (by normalized email) are never duplicated;
 *     only null fields are merged into them.
 *   - Suppressed addresses are never imported (suppression records preserved).
 *   - Imported contacts are review_status 'pending' — they cannot enter
 *     campaigns until a human approves them in the Review Queue.
 *   - Original research metadata is preserved in contact flags; the original
 *     reply text becomes an inbound message in the unified inbox so the
 *     conversation can be continued.
 *   - Companies are matched by domain (never duplicated), linked as 'new'.
 */
import { readFileSync } from "node:fs";
import { loadEnvFiles } from "./lib/load-env";
import { getRepository } from "../src/server/db";

interface LeadRow {
  person_id: string; name: string; email: string; job_title: string | null;
  company_name: string | null; company_domain: string | null; linkedin_url: string | null;
  country: string | null; phone: string | null; why_hot: string | null;
  replied_at: string | null; became_hot_at: string | null; campaign_id: string | null;
  lead_status: string | null; follow_up_notes: string | null; last_synced_at: string | null;
}

const IMPORT_BATCH = "huanda-leads-2026-11-10";
const FILE_NAME = "Huanda Leads.xlsx";

async function main() {
  loadEnvFiles();
  const path = process.argv[2];
  if (!path) throw new Error("Usage: tsx scripts/import-huanda-leads.ts <rows.json>");
  const rows = JSON.parse(readFileSync(path, "utf8")) as LeadRow[];
  const repo = getRepository();
  const huanda = (await repo.listBrands()).find((b) => b.slug === "huanda-shop");
  if (!huanda) throw new Error("huanda-shop brand not found");

  // Per-import source rows, one per original campaign (cached).
  const sourceByCampaign = new Map<string, string>();
  async function sourceFor(campaignId: string | null): Promise<string> {
    const key = campaignId ?? "unknown";
    if (sourceByCampaign.has(key)) return sourceByCampaign.get(key)!;
    const src = await repo.insertSource({
      provider: "import",
      sourceUrl: `import://${IMPORT_BATCH}/${FILE_NAME}/campaign/${key}`,
      title: `${FILE_NAME} — previous app campaign ${key}`,
      sourceType: "import",
      usageRights: null,
      jobId: null,
    });
    sourceByCampaign.set(key, src.id);
    return src.id;
  }

  const stats = {
    rows: rows.length, imported: 0, existing: 0, suppressed: 0, noEmail: 0,
    companiesReused: 0, companiesCreated: 0, merged: 0, threadsCreated: 0, errors: 0,
  };
  const errors: { row: string; error: string }[] = [];

  for (const row of rows) {
    const email = (row.email ?? "").trim().toLowerCase();
    if (!email || !email.includes("@")) { stats.noEmail++; continue; }
    try {
      if (await repo.isSuppressed(huanda.id, email)) { stats.suppressed++; continue; }

      const existing = await repo.findContactByEmail(huanda.id, email);
      if (existing) {
        stats.existing++;
        const patch: Record<string, unknown> = {};
        if (!existing.fullName && row.name) patch.fullName = row.name;
        const existingContact = (await repo.listContacts(huanda.id, { companyId: existing.companyId ?? undefined, limit: 200 })).items.find((c) => c.id === existing.id);
        if (existingContact && row.job_title && !existingContact.role) patch.role = row.job_title;
        if (existingContact && row.linkedin_url && !existingContact.profileUrl) patch.profileUrl = row.linkedin_url;
        if (Object.keys(patch).length) {
          await repo.updateContact(huanda.id, existing.id, patch as never);
          stats.merged++;
        }
        continue;
      }

      // Company: match by domain, else by name+country, else create.
      const domain = (row.company_domain ?? "").trim().toLowerCase() || null;
      const country = row.country && /^[A-Za-z]{2}$/.test(row.country) ? row.country.toUpperCase() : null;
      let companyId: string | null = null;
      if (domain) {
        const byDomain = await repo.findCompanyByDomain(domain);
        if (byDomain) { companyId = byDomain.id; stats.companiesReused++; }
      }
      if (!companyId && row.company_name) {
        const byName = await repo.findCompanyByNameCountry(row.company_name.trim(), country);
        if (byName) { companyId = byName.id; stats.companiesReused++; }
      }
      if (!companyId) {
        const company = await repo.insertCompany({
          canonicalName: (row.company_name ?? email.split("@")[1]!).trim(),
          displayName: (row.company_name ?? email.split("@")[1]!).trim(),
          normalizedDomain: domain, website: domain ? `https://${domain}` : null,
          countryCode: country, industry: null, description: null, buyerType: null, buyingSignal: null,
        });
        companyId = company.id;
        stats.companiesCreated++;
      }
      await repo.upsertBrandCompany({
        brandId: huanda.id, companyId, status: "new", fitScore: null, confidence: null,
        scoreExplanation: null, flags: ["import"], notes: `Imported from ${FILE_NAME} (${IMPORT_BATCH})`,
      });

      const sourceId = await sourceFor(row.campaign_id);
      const flags = [
        `import:${IMPORT_BATCH}`,
        `import:file=${FILE_NAME}`,
        `import:person_id=${row.person_id}`,
        row.campaign_id ? `import:original_campaign=${row.campaign_id}` : null,
        row.lead_status ? `import:lead_status=${row.lead_status.replace(/\s+/g, "_")}` : null,
        row.became_hot_at ? `import:became_hot_at=${row.became_hot_at}` : null,
        row.replied_at ? `import:replied_at=${row.replied_at}` : null,
        "conversation:replied_to_previous_outreach",
      ].filter((f): f is string => !!f);

      const contact = await repo.createContact({
        brandId: huanda.id, companyId, fullName: row.name?.trim() || email.split("@")[0]!,
        role: row.job_title?.trim() || null, department: null,
        profileUrl: row.linkedin_url?.trim() || null, email,
        emailStatus: "unknown", emailSourceId: null, verificationProvider: null, verifiedAt: null,
        influence: null, confidence: null, sourceId, reviewStatus: "pending", phone: null,
        discoveredBy: "lead_import", flags,
      });

      // Preserve the actual reply in the unified inbox so the conversation
      // can be continued from the correct prospect/company context.
      if (row.why_hot) {
        const subject = `Imported conversation — ${row.company_name ?? contact.fullName}`;
        const threadId = await repo.createThread({
          brandId: huanda.id, mailboxId: null, contactId: contact.id, companyId,
          campaignId: null, recipientId: null, subject, status: "open", assignedTo: null,
          starred: true, needsAttention: true, isRead: false,
          lastMessageAt: row.replied_at ?? row.became_hot_at ?? new Date().toISOString(),
        });
        await repo.createMessage({
          brandId: huanda.id, mailboxId: null, threadId, campaignId: null, recipientId: null,
          direction: "inbound", fromAddress: email, toAddresses: ["amber@huanda.shop"],
          ccAddresses: [], bccAddresses: [],
          subject, bodyText: row.why_hot, rfcMessageId: `<import-${row.person_id}@${IMPORT_BATCH}>`,
          inReplyTo: null, referencesIds: [],
          aiClassification: null, aiConfidence: null, aiSummary: null,
          aiRecommendedAction: null, classifiedAt: null,
        });
        stats.threadsCreated++;
      }
      stats.imported++;
    } catch (err) {
      stats.errors++;
      errors.push({ row: email, error: err instanceof Error ? err.message.slice(0, 200) : String(err) });
    }
  }

  console.log("IMPORT STATS:", JSON.stringify(stats, null, 1));
  if (errors.length) console.log("ERRORS:", JSON.stringify(errors, null, 1));
}

main().catch((e) => { console.error(e); process.exit(1); });
