import type {
  Brand, BudgetSettings, EnrichmentCandidate, ProviderSettings, Repository,
} from "@/server/db/types";
import { getContactProviders } from "./registry";
import type { ContactCandidate, ContactProvider, ContactDiscoveryContext } from "./types";
import { generateEmailCandidates } from "./email-patterns";
import { classifyDomainRelationship } from "./domain-attribution";

/**
 * Intelligent provider router (PERMA §2). Central policy:
 * - Free providers are the permanent foundation and always eligible unless
 *   an admin disables them or they lack configuration.
 * - Paid providers run only when enabled, configured, NOT in free-only mode,
 *   and inside the approved budget/quota limits.
 * - Every provider outcome (success / failed / skipped-with-reason) is
 *   recorded in provider_attempts. No provider failure stops the pipeline.
 * - Duplicate enrichment is prevented by a per-provider cooldown check.
 */

export interface SkippedProvider {
  provider: string;
  reason: string;
}

export interface EligibilityInput {
  providers: ContactProvider[];
  settings: Map<string, ProviderSettings>;
  budget: BudgetSettings;
  /** Platform-wide paid spend this calendar month (cents). */
  monthlySpendCents: number;
  monthlySpendByProvider: Map<string, number>;
  /** Platform-wide paid calls today. */
  dailyPaidCalls: number;
  dailyCallsByProvider: Map<string, number>;
}

/** Pure eligibility policy — unit-tested without a database. */
export function selectContactProviders(input: EligibilityInput): {
  eligible: { provider: ContactProvider; settings: ProviderSettings }[];
  skipped: SkippedProvider[];
} {
  const eligible: { provider: ContactProvider; settings: ProviderSettings }[] = [];
  const skipped: SkippedProvider[] = [];
  const sorted = [...input.providers].sort(
    (a, b) => (input.settings.get(a.name)?.priority ?? 100) - (input.settings.get(b.name)?.priority ?? 100),
  );
  for (const p of sorted) {
    const s = input.settings.get(p.name);
    if (!s) { skipped.push({ provider: p.name, reason: "no settings row" }); continue; }
    if (!s.enabled) { skipped.push({ provider: p.name, reason: "disabled by admin" }); continue; }
    if (!p.isConfigured()) { skipped.push({ provider: p.name, reason: p.setupHint() ?? "not configured" }); continue; }
    if (p.costTier === "paid") {
      if (input.budget.freeOnly) { skipped.push({ provider: p.name, reason: "free-only mode" }); continue; }
      if (input.monthlySpendCents + s.costPerCallCents > input.budget.monthlyBudgetCents) {
        skipped.push({ provider: p.name, reason: "monthly budget exhausted" }); continue;
      }
      if (s.monthlyLimitCents != null &&
          (input.monthlySpendByProvider.get(p.name) ?? 0) + s.costPerCallCents > s.monthlyLimitCents) {
        skipped.push({ provider: p.name, reason: "provider monthly limit reached" }); continue;
      }
      if (input.budget.dailyCallLimit != null && input.dailyPaidCalls >= input.budget.dailyCallLimit) {
        skipped.push({ provider: p.name, reason: "platform daily call limit reached" }); continue;
      }
    }
    if (s.dailyCallLimit != null && (input.dailyCallsByProvider.get(p.name) ?? 0) >= s.dailyCallLimit) {
      skipped.push({ provider: p.name, reason: "provider daily call limit reached" }); continue;
    }
    eligible.push({ provider: p, settings: s });
  }
  return { eligible, skipped };
}

export interface EnrichmentRunOptions {
  /** Max companies to process in this run (bounded: synchronous dev runs). */
  companyLimit?: number;
  /** Max contacts created per company. */
  perCompanyLimit?: number;
  /** Days before a company/provider may be re-enriched. */
  cooldownDays?: number;
  /** Injectable providers (tests). Defaults to the registry. */
  providers?: ContactProvider[];
  /** Injectable HTML fetcher passed through to providers (tests). */
  fetchHtml?: ContactDiscoveryContext["fetchHtml"];
}

export interface EnrichmentSummary {
  companiesProcessed: number;
  contactsCreated: number;
  /** Contacts reassigned to the real owner of a third-party email domain. */
  reassigned: number;
  duplicates: number;
  errors: number;
  providersUsed: string[];
  providersSkipped: SkippedProvider[];
  patternEmailsGenerated: number;
}

async function loadEligibility(repo: Repository, providers: ContactProvider[]): Promise<EligibilityInput> {
  const settingsList = await repo.listProviderSettings();
  const settings = new Map(settingsList.map((s) => [s.provider, s]));
  const budget = await repo.getBudgetSettings();
  const monthlySpendCents = await repo.getMonthlySpendCents();
  const monthlySpendByProvider = new Map<string, number>();
  const dailyCallsByProvider = new Map<string, number>();
  let dailyPaidCalls = 0;
  for (const s of settingsList) {
    monthlySpendByProvider.set(s.provider, await repo.getMonthlySpendCents(s.provider));
    dailyCallsByProvider.set(s.provider, await repo.getDailyCalls(s.provider));
    if (s.costTier === "paid") dailyPaidCalls += dailyCallsByProvider.get(s.provider)!;
  }
  return { providers, settings, budget, monthlySpendCents, monthlySpendByProvider, dailyPaidCalls, dailyCallsByProvider };
}

async function persistCandidate(
  repo: Repository,
  brand: Brand,
  company: EnrichmentCandidate,
  cand: ContactCandidate,
  providerName: string,
): Promise<"created" | "duplicate" | "reassigned"> {
  // Email-level dedupe across providers (PERMA §10.7).
  if (cand.email && (await repo.findContactByEmail(brand.id, cand.email))) return "duplicate";

  const source = await repo.insertSource({
    provider: providerName,
    sourceUrl: cand.evidenceUrl,
    title: cand.evidenceTitle ?? cand.evidenceUrl ?? `contact via ${providerName}`,
    sourceType: cand.emailKind === "generated" ? "generated_pattern" : "contact_discovery",
    usageRights: cand.emailKind === "generated"
      ? "internally generated pattern candidate — not a discovered address"
      : "public page / public API response",
    jobId: null,
  });

  // ── Domain attribution (Phase 1A) ──
  let targetCompanyId = company.companyId;
  const flags: string[] = [];
  let confidence = cand.confidence;
  if (cand.email) {
    const emailDomain = cand.email.split("@")[1]!.toLowerCase();
    const hostDomain = company.normalizedDomain ?? safeDomain(company.website ?? "");
    const rel = classifyDomainRelationship(emailDomain, hostDomain);
    if (rel === "group_candidate") {
      flags.push("group_domain_uncertain");
      confidence = "low"; // human confirms the group relationship
    } else if (rel === "unrelated") {
      // NEVER attach a third party's email to the host company. Find or
      // create the real domain owner as a research candidate instead.
      let owner = await repo.findCompanyByDomain(emailDomain);
      if (!owner) {
        owner = await repo.insertCompany({
          canonicalName: emailDomain, displayName: emailDomain,
          normalizedDomain: emailDomain, website: `https://${emailDomain}`,
          countryCode: null, industry: null, description: null, buyerType: null, buyingSignal: null,
        });
      }
      const bc = await repo.getBrandCompany(brand.id, owner.id);
      if (!bc) {
        await repo.upsertBrandCompany({
          brandId: brand.id, companyId: owner.id, status: "needs_review",
          fitScore: null, confidence: null, scoreExplanation: null,
          flags: ["third_party_email_domain"], notes: null,
        });
      }
      // Evidence is never discarded: the reassignment itself is recorded
      // with the original page as its source.
      await repo.insertEvidence({
        companyId: owner.id, sourceId: source.id,
        claimType: "third_party_email_domain",
        claimText: `Email ${cand.email} was published on ${company.website ?? company.normalizedDomain} but belongs to ${emailDomain}; reassigned to the domain owner.`,
        excerpt: cand.excerpt, observedAt: new Date().toISOString(), confidence: 80,
      });
      await repo.insertAuditEvent({
        actorId: null, brandId: brand.id, entity: "company", entityId: owner.id,
        action: "attribution_reassign",
        metadata: { email: cand.email, fromCompany: company.companyId, toCompany: owner.id, emailDomain },
      });
      targetCompanyId = owner.id;
      flags.push("third_party_domain_reassigned");
      confidence = "low";
    }
  }

  try {
    await repo.createContact({
      brandId: brand.id,
      companyId: targetCompanyId,
      fullName: cand.fullName,
      role: cand.role,
      department: cand.department,
      profileUrl: cand.profileUrl,
      email: cand.email,
      emailStatus: cand.email == null ? "unknown" : cand.emailKind === "generated" ? "generated" : "found",
      emailSourceId: cand.email ? source.id : null,
      verificationProvider: null,
      verifiedAt: null,
      influence: null,
      confidence,
      sourceId: source.id,
      reviewStatus: "pending", // PERMA §8: no automatic approval
      phone: cand.phone,
      discoveredBy: providerName,
      flags,
    });
    return flags.includes("third_party_domain_reassigned") ? "reassigned" : "created";
  } catch (err) {
    // Unique (brand, company, normalized_name) or (brand, lower(email)).
    if (err instanceof Error && /unique|duplicate/i.test(err.message)) return "duplicate";
    throw err;
  }
}

/**
 * Run contact enrichment for one brand: router-selected providers discover
 * contacts per company, then the internal pattern generator creates
 * candidates for name-only contacts. Everything lands in the approval queue
 * as `pending`; nothing is sent anywhere.
 */
export async function runContactEnrichment(
  repo: Repository,
  brand: Brand,
  opts: EnrichmentRunOptions = {},
): Promise<EnrichmentSummary> {
  const companyLimit = Math.min(opts.companyLimit ?? 10, 50);
  const perCompanyLimit = Math.min(opts.perCompanyLimit ?? 5, 25);
  const cooldownDays = opts.cooldownDays ?? 7;
  const providers = opts.providers ?? getContactProviders();

  const summary: EnrichmentSummary = {
    companiesProcessed: 0, contactsCreated: 0, reassigned: 0, duplicates: 0, errors: 0,
    providersUsed: [], providersSkipped: [], patternEmailsGenerated: 0,
  };

  const eligibility = await loadEligibility(repo, providers);
  const { eligible, skipped } = selectContactProviders(eligibility);
  summary.providersSkipped = skipped;

  const companies = await repo.listEnrichmentCandidates(brand.id, { limit: companyLimit, cooldownDays });

  for (const company of companies) {
    summary.companiesProcessed += 1;
    let createdForCompany = 0;
    for (const { provider, settings } of eligible) {
      if (createdForCompany >= perCompanyLimit) break;
      // Duplicate-enrichment prevention (PERMA §2).
      if (await repo.hasRecentAttempt(brand.id, provider.name, company.companyId, "contact_discovery", cooldownDays)) {
        await repo.recordProviderAttempt({
          brandId: brand.id, companyId: company.companyId, provider: provider.name,
          operation: "contact_discovery", status: "skipped", error: `cooldown ${cooldownDays}d`,
          calls: 0, costCents: 0, results: 0, durationMs: null, detail: {},
        });
        continue;
      }
      const started = Date.now();
      try {
        const candidates = await provider.discoverContacts({
          brandId: brand.id, company, limit: perCompanyLimit - createdForCompany,
          fetchHtml: opts.fetchHtml,
        });
        await repo.recordProviderAttempt({
          brandId: brand.id, companyId: company.companyId, provider: provider.name,
          operation: "contact_discovery", status: "success", error: null,
          calls: 1, costCents: settings.costPerCallCents, results: candidates.length,
          durationMs: Date.now() - started, detail: {},
        });
        if (!summary.providersUsed.includes(provider.name)) summary.providersUsed.push(provider.name);
        for (const cand of candidates) {
          if (createdForCompany >= perCompanyLimit) break;
          const r = await persistCandidate(repo, brand, company, cand, provider.name);
          if (r === "created") { createdForCompany += 1; summary.contactsCreated += 1; }
          else if (r === "reassigned") summary.reassigned += 1;
          else summary.duplicates += 1;
        }
      } catch (err) {
        // Provider failure must never stop the pipeline (PERMA §2).
        summary.errors += 1;
        await repo.recordProviderAttempt({
          brandId: brand.id, companyId: company.companyId, provider: provider.name,
          operation: "contact_discovery", status: "failed",
          error: err instanceof Error ? err.message.slice(0, 300) : "provider error",
          calls: 1, costCents: 0, results: 0, durationMs: Date.now() - started, detail: {},
        });
      }
    }
  }

  // ── Pattern pass: generate candidates for name-only contacts ──
  const patternSettings = eligibility.settings.get("email_pattern");
  if (patternSettings?.enabled) {
    const domainless = (c: EnrichmentCandidate) =>
      c.normalizedDomain ?? (c.website ? safeDomain(c.website) : null);
    for (const company of companies) {
      const domain = domainless(company);
      if (!domain) continue;
      const { items: existing } = await repo.listContacts(brand.id, { companyId: company.companyId, limit: 100 });
      for (const contact of existing) {
        if (contact.email) continue;
        const candidates = generateEmailCandidates(contact.fullName, domain);
        if (candidates.length === 0) continue;
        const source = await repo.insertSource({
          provider: "email_pattern",
          sourceUrl: null,
          title: `Generated pattern candidates: ${candidates.join(", ")}`.slice(0, 300),
          sourceType: "generated_pattern",
          usageRights: "internally generated pattern candidate — not a discovered address",
          jobId: null,
        });
        // Top candidate goes on the contact; the rest are documented above.
        await repo.updateContact(brand.id, contact.id, {
          email: candidates[0]!, emailStatus: "generated", emailSourceId: source.id,
        });
        summary.patternEmailsGenerated += 1;
      }
    }
    await repo.recordProviderAttempt({
      brandId: brand.id, companyId: null, provider: "email_pattern",
      operation: "contact_discovery", status: "success", error: null,
      calls: 0, costCents: 0, results: summary.patternEmailsGenerated, durationMs: null, detail: {},
    });
  }

  await repo.insertAuditEvent({
    actorId: null, brandId: brand.id, entity: "enrichment_run", entityId: null,
    action: "contact_enrichment",
    metadata: { ...summary, skipped: summary.providersSkipped.map((s) => `${s.provider}: ${s.reason}`) },
  });
  return summary;
}

function safeDomain(website: string): string | null {
  try { return new URL(website).hostname.replace(/^www\./, "").toLowerCase(); } catch { return null; }
}
