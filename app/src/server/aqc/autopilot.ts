import type { Brand, Repository } from "@/server/db/types";
import { validateCompany, validateContact, VALIDATION_VERSION } from "./validate";
import { classifyCompany, classifyContact, pickFlagsAfter, pickCorrectionsToApply } from "./classify";
import { matchCompanyToProducts } from "../matching/product-catalog-engine";
import { prepareCampaignForCompany } from "./campaign-integration";
import { getAiProvider } from "../ai/registry";

/** Every classification tag the autopilot itself can add. Always stripped
 *  before adding this run's result, so a company reclassified between runs
 *  (e.g. qualified → gated-by-prior-flag, once a hard-gate check is added)
 *  never ends up carrying two contradictory classification flags at once. */
const AQC_CLASSIFICATION_FLAGS = new Set([
  "aqc_invalid_non_operating", "aqc_exception_conflicting_evidence", "aqc_gated_by_prior_flag",
  "aqc_qualified_distributor_prospect", "aqc_qualified_institutional_prospect", "aqc_qualified_end_user_prospect",
  "aqc_needs_more_research", "aqc_irrelevant_no_product_fit", "aqc_nurture",
]);

function hostOf(url: string | null): string | null {
  if (!url) return null;
  try { return new URL(url).hostname.toLowerCase().replace(/^www\./, ""); } catch { return null; }
}

/** A freshly-created validation supersedes any earlier validation for the
 *  same entity. Without this, an old "pending" row from a prior pass would
 *  sit in the exception queue forever even after a newer pass resolved it
 *  — the review page would show stale, already-settled findings. */
async function closeSupersededValidations(repo: Repository, brandId: string, entityType: "company" | "contact", entityId: string, keepId: string): Promise<void> {
  const rows = await repo.listQualityValidations(brandId, { entityType, entityId, reviewStatus: "pending", limit: 50 });
  for (const r of rows) {
    if (r.id === keepId) continue;
    await repo.reviewQualityValidation(brandId, r.id, "accepted", null);
  }
}

export interface AutopilotSummary {
  companiesProcessed: number;
  companiesSkippedAlreadyResolved: number;
  companyDispositions: Record<string, number>;
  contactsProcessed: number;
  contactsSkippedAlreadyResolved: number;
  contactDispositions: Record<string, number>;
  exceptionsRemaining: number;
  currentlyQualifiedCount: number;
  campaignPrep: Record<string, number>;
}

/**
 * Autonomous Quality Control autopilot (Phase 8.1). Runs the full
 * discover→validate→classify→correct→certify pipeline for every company
 * and contact that hasn't already been resolved by a previous run (or by a
 * human) — skips records whose latest validation is already settled under
 * the current VALIDATION_VERSION, so re-running never reprocesses
 * unchanged records or duplicates work after an interruption.
 *
 * What this DOES automatically (per explicit instruction): classify
 * companies into the 8-category taxonomy, apply clear corrections
 * (duplicate resolution, country/name fixes), set contact review status,
 * refresh campaign-segment audiences.
 *
 * What this NEVER does: send anything externally, fabricate a person or
 * email, or call a weak product match "qualified" — only a strong,
 * evidenced match (2+ independent keyword hits) can qualify a company.
 * Genuinely contradictory cases are left as exceptions for a human.
 */
export async function runAutonomousQualityControl(repo: Repository, brand: Brand): Promise<AutopilotSummary> {
  const companies = await repo.listBrandCompanies(brand.id, { limit: 1000 });
  const products = await repo.listProducts(brand.id);
  const { PRODUCT_SEED } = await import("../matching/product-catalog-seed");
  const keywordsByCategory = new Map(PRODUCT_SEED.map((p) => [p.category, p.matchKeywords]));
  const productsWithKeywords = products.map((p) => ({ ...p, matchKeywords: keywordsByCategory.get(p.category) ?? [] }));

  // Pre-compute exact-domain duplicate groups once: keep whichever has more
  // evidence (tie-break: created first), everyone else in the group is a
  // clear, unambiguous duplicate of that survivor.
  const byDomain = new Map<string, typeof companies.items>();
  for (const c of companies.items) {
    if (!c.normalizedDomain) continue;
    const arr = byDomain.get(c.normalizedDomain) ?? [];
    arr.push(c);
    byDomain.set(c.normalizedDomain, arr);
  }
  const duplicateOf = new Map<string, string>(); // companyId -> survivor companyId
  for (const group of byDomain.values()) {
    if (group.length < 2) continue;
    const withEvidence = await Promise.all(group.map(async (c) => ({ c, detail: await repo.getCompanyDetail(brand.id, c.id) })));
    const survivor = withEvidence.reduce((best, cur) =>
      (cur.detail?.evidence.length ?? 0) > (best.detail?.evidence.length ?? 0) ? cur : best,
    ).c;
    for (const { c } of withEvidence) {
      if (c.id !== survivor.id) duplicateOf.set(c.id, survivor.id);
    }
  }

  const existingValidations = await repo.listQualityValidations(brand.id, { entityType: "company", limit: 2000 });
  const latestByCompany = new Map<string, (typeof existingValidations)[number]>();
  for (const v of existingValidations) {
    const prev = latestByCompany.get(v.entityId);
    if (!prev || v.validatedAt > prev.validatedAt) latestByCompany.set(v.entityId, v);
  }

  const companyDispositions: Record<string, number> = {};
  let companiesProcessed = 0;
  let companiesSkipped = 0;

  for (const c of companies.items) {
    // A company already approved or rejected represents a FINAL decision —
    // by a human, or by an earlier process before this autopilot existed.
    // That is exactly the "commercial authorization" the brief says never
    // to remove. The autopilot's job is the backlog genuinely "awaiting
    // review" (new / needs_review); it must never re-litigate a settled one.
    if (c.brandStatus === "approved" || c.brandStatus === "rejected") {
      companiesSkipped++;
      continue;
    }
    const already = latestByCompany.get(c.id);
    if (already && already.validationVersion === VALIDATION_VERSION && already.reviewStatus !== "pending") {
      companiesSkipped++;
      continue;
    }
    const detail = await repo.getCompanyDetail(brand.id, c.id);
    if (!detail) continue;

    // Always recompute from the CURRENT evidence (deterministic, zero API
    // cost) rather than only once-ever — a company reprocessed after new
    // research evidence was added (Phase 8.2) must be scored against that
    // new evidence, not whatever matches happened to exist beforehand.
    let matches: Awaited<ReturnType<typeof repo.listCompanyProductMatches>> = [];
    if (productsWithKeywords.length > 0) {
      const computed = matchCompanyToProducts(detail, productsWithKeywords);
      await repo.replaceCompanyProductMatches(brand.id, c.id, computed);
      matches = await repo.listCompanyProductMatches(brand.id, c.id);
    }

    const validation = validateCompany(detail, companies.items.map((x) => ({ id: x.id, normalizedDomain: x.normalizedDomain })));
    const result = classifyCompany(detail, validation, matches, duplicateOf.get(c.id) ?? null);

    // The classification/status/flag update always happens — even for an
    // exception, the record must honestly reflect "this is an exception
    // and why", never stay stuck on a stale classification from a prior
    // run. Only FIELD corrections (country/name — facts that need human
    // confirmation) are withheld for genuine exceptions.
    const flagsWithoutStaleClassification = detail.brand.flags.filter((f) => !AQC_CLASSIFICATION_FLAGS.has(f) && !f.startsWith("aqc_duplicate_of:"));
    if (!result.isException) {
      const corrections = pickCorrectionsToApply(validation.proposedCorrections);
      if (Object.keys(corrections).length > 0) {
        await repo.updateCompany(brand.id, c.id, corrections as never, null);
      }
    }
    await repo.upsertBrandCompany({
      brandId: brand.id, companyId: c.id, status: result.newStatus,
      fitScore: detail.brand.fitScore, confidence: detail.brand.confidence, scoreExplanation: detail.brand.scoreExplanation,
      flags: pickFlagsAfter(flagsWithoutStaleClassification, result.addFlag, result.removeFlags),
      notes: `${detail.brand.notes ?? ""}\n\n[AQC autopilot ${VALIDATION_VERSION}] ${result.reasoning}`.trim(),
    });

    const newValidationId = await repo.createQualityValidation({ ...validation, brandId: brand.id });
    if (!result.isException) await repo.reviewQualityValidation(brand.id, newValidationId, "accepted", null);
    await closeSupersededValidations(repo, brand.id, "company", c.id, newValidationId);

    companyDispositions[result.classification] = (companyDispositions[result.classification] ?? 0) + 1;
    companiesProcessed++;
  }

  // ── Contacts ──────────────────────────────────────────────
  const contactsRes = await repo.listContacts(brand.id, { limit: 1000 });
  const companyById = new Map(companies.items.map((c) => [c.id, c]));
  const existingContactValidations = await repo.listQualityValidations(brand.id, { entityType: "contact", limit: 2000 });
  const latestByContact = new Map<string, (typeof existingContactValidations)[number]>();
  for (const v of existingContactValidations) {
    const prev = latestByContact.get(v.entityId);
    if (!prev || v.validatedAt > prev.validatedAt) latestByContact.set(v.entityId, v);
  }

  const seenApprovedEmails = new Set<string>();
  for (const ct of contactsRes.items) if (ct.reviewStatus === "approved" && ct.email) seenApprovedEmails.add(ct.email.toLowerCase().trim());

  const contactDispositions: Record<string, number> = {};
  let contactsProcessed = 0;
  let contactsSkipped = 0;

  for (const ct of contactsRes.items) {
    const already = latestByContact.get(ct.id);
    if (already && already.validationVersion === VALIDATION_VERSION && already.reviewStatus !== "pending") {
      contactsSkipped++;
      continue;
    }
    if (ct.reviewStatus === "rejected") {
      // A human or an earlier/external process already closed this out — nothing to
      // reprocess, but close any stale pending validation so it never lingers in the
      // exception queue for an entity that's already resolved.
      if (already?.reviewStatus === "pending") await repo.reviewQualityValidation(brand.id, already.id, "accepted", null);
      contactsSkipped++;
      continue;
    }

    const company = companyById.get(ct.companyId);
    const key = ct.email?.toLowerCase().trim();
    const isDup = !!key && ct.reviewStatus !== "approved" && seenApprovedEmails.has(key);
    const result = classifyContact(ct, isDup);

    const allContactsLite = contactsRes.items.map((c) => ({ id: c.id, email: c.email }));
    const validation = validateContact(brand.id, ct, hostOf(company?.website ?? null), allContactsLite);

    if (result.newReviewStatus !== "pending") {
      await repo.setContactReviewStatus(brand.id, [ct.id], result.newReviewStatus, null);
      if (result.addFlag) await repo.updateContact(brand.id, ct.id, { flags: pickFlagsAfter(ct.flags, result.addFlag, []) });
      if (result.newReviewStatus === "approved" && key) seenApprovedEmails.add(key);
    }

    const newValidationId = await repo.createQualityValidation(validation);
    if (result.newReviewStatus !== "pending") await repo.reviewQualityValidation(brand.id, newValidationId, "accepted", null);
    await closeSupersededValidations(repo, brand.id, "contact", ct.id, newValidationId);

    contactDispositions[result.newReviewStatus] = (contactDispositions[result.newReviewStatus] ?? 0) + 1;
    contactsProcessed++;
  }

  // ── Campaign preparation ────────────────────────────────────────────────
  // Re-scans every currently-approved, autopilot-qualified company (not just
  // ones classified in this exact call) so this stays idempotent across
  // repeated runs — e.g. after a later contact-enrichment pass adds a named
  // decision-maker to a company that was qualified in an earlier run.
  // prepareCampaignForCompany's own existing-draft check prevents duplicates.
  const campaignPrep: Record<string, number> = { draftCreated: 0, recipientAdded: 0, skipped: 0 };
  const refreshed = await repo.listBrandCompanies(brand.id, { limit: 1000 });
  const qualifiedNow = refreshed.items.filter(
    (c) => c.brandStatus === "approved" && c.flags.some((f) => f.startsWith("aqc_qualified_")),
  );
  if (qualifiedNow.length > 0) {
    const campaigns = await repo.listCampaigns(brand.id);
    const campaignIdByName = new Map(campaigns.map((cp) => [cp.name, cp.id]));
    const ai = getAiProvider();
    const allContactsNow = await repo.listContacts(brand.id, { limit: 5000 });
    for (const qc of qualifiedNow) {
      const classificationFlag = qc.flags.find((f) => f.startsWith("aqc_qualified_"));
      if (!classificationFlag) continue;
      const classification = classificationFlag.slice("aqc_".length);
      const detail = await repo.getCompanyDetail(brand.id, qc.id);
      if (!detail) continue;
      const matches = await repo.listCompanyProductMatches(brand.id, qc.id);
      const companyContacts = allContactsNow.items.filter((ct) => ct.companyId === qc.id);
      // A transient AI/provider failure while drafting ONE company's email
      // must never crash classification for everyone else (same principle
      // as the discovery pipeline's own per-candidate try/catch).
      try {
        const prep = await prepareCampaignForCompany(repo, ai, brand.id, detail, classification as never, matches, companyContacts, campaignIdByName);
        if (prep.draftCreated) campaignPrep.draftCreated!++;
        if (prep.recipientAdded) campaignPrep.recipientAdded!++;
        if (prep.skippedReason) campaignPrep.skipped!++;
      } catch (err) {
        campaignPrep.errors = (campaignPrep.errors ?? 0) + 1;
        console.error(`campaign prep failed for ${qc.displayName}:`, err instanceof Error ? err.message : err);
      }
    }
  }

  const exceptions = await repo.listQualityValidations(brand.id, { reviewStatus: "pending", limit: 1000 });

  return {
    companiesProcessed, companiesSkippedAlreadyResolved: companiesSkipped, companyDispositions,
    contactsProcessed, contactsSkippedAlreadyResolved: contactsSkipped, contactDispositions,
    exceptionsRemaining: exceptions.length,
    currentlyQualifiedCount: qualifiedNow.length, campaignPrep,
  };
}
