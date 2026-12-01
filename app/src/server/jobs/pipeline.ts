import { getRepository } from "@/server/db";
import type { Brand, DiscoveryJob, NewCompany, Repository } from "@/server/db/types";
import { getSearchProvider } from "@/server/discovery/registry";
import { getAiProvider } from "@/server/ai/registry";
import type { RawCandidate } from "@/server/discovery/types";
import { normalizeCompanyName, identityKey } from "@/server/normalize/name";
import { isGenericPlatformDomain, normalizeDomain, normalizeWebsite } from "@/server/normalize/domain";
import { isValidCountryCode } from "@/lib/countries";
import { politeFetch } from "@/server/fetch/polite-fetch";
import { computeFitScore } from "@/server/scoring/fitScore";

/**
 * Discovery pipeline (PRD §7): search → normalize → dedupe → evidence →
 * AI extraction (optional) → brand fit scoring → review flags.
 * Every assertion is stored with its source URL and observation timestamp.
 * Unknown facts stay unknown; nothing is invented.
 */

export interface PipelineCounts {
  found: number;
  accepted: number;
  duplicate: number;
  rejected: number;
  needsReview: number;
}

interface CandidateOutcome {
  kind: "found" | "duplicate" | "rejected" | "needs_review";
  companyId: string | null;
  reason: string | null;
  identity: string;
}

async function upsertCandidate(
  repo: Repository,
  brand: Brand,
  job: DiscoveryJob,
  cand: RawCandidate,
): Promise<CandidateOutcome> {
  const displayName = cand.name.trim().slice(0, 200);
  if (!displayName) {
    return { kind: "rejected", companyId: null, reason: "empty company name", identity: identityKey(null, cand.name, cand.countryCode) };
  }
  const canonicalName = normalizeCompanyName(displayName);
  if (!canonicalName) {
    return { kind: "rejected", companyId: null, reason: "name reduced to nothing after normalization", identity: identityKey(null, cand.name, cand.countryCode) };
  }
  const domain = normalizeDomain(cand.website);
  const website = normalizeWebsite(cand.website);
  const country = cand.countryCode && isValidCountryCode(cand.countryCode.toUpperCase())
    ? cand.countryCode.toUpperCase()
    : null;
  const identity = identityKey(domain, displayName, country);
  const flags: string[] = [];

  // Generic platforms (facebook.com/...) cannot identify a company → review.
  if (cand.website && isGenericPlatformDomain(domain)) {
    flags.push("generic_platform_url");
  }

  // ── Dedupe: canonical domain first, then normalized name+country ──
  let existing = domain ? await repo.findCompanyByDomain(domain) : null;
  let dupReason: string | null = null;
  if (existing) {
    dupReason = `same canonical domain (${domain})`;
  } else if (!domain) {
    existing = await repo.findCompanyByNameCountry(canonicalName, country);
    if (existing) dupReason = "same normalized name + country";
  }
  if (existing) {
    // Merge is reversible: we keep both records' evidence; brand link may still be new.
    const bc = await repo.getBrandCompany(brand.id, existing.id);
    if (!bc) {
      // Company known globally, new to this brand → evaluate for this brand.
      await scoreAndLink(repo, brand, job, existing, cand, flags);
      return { kind: "found", companyId: existing.id, reason: `existing company linked to brand (${dupReason})`, identity };
    }
    await repo.insertAuditEvent({
      actorId: null, brandId: brand.id, entity: "company", entityId: existing.id,
      action: "dedupe_skip", metadata: { reason: dupReason, jobId: job.id },
    });
    return { kind: "duplicate", companyId: existing.id, reason: dupReason, identity };
  }

  // ── New company ──
  const company = await repo.insertCompany({
    canonicalName,
    displayName,
    normalizedDomain: domain,
    website,
    countryCode: country,
    industry: cand.industry,
    description: cand.description,
    buyerType: cand.buyerType,
    buyingSignal: cand.buyingSignal,
  });

  // Evidence: the discovery source itself (traceable provenance).
  const source = await repo.insertSource({
    provider: job.filters.provider,
    sourceUrl: cand.sourceUrl,
    title: cand.sourceTitle ?? cand.sourceUrl,
    sourceType: job.filters.provider === "csv" ? "csv_import" : "search_result",
    usageRights: job.filters.provider === "csv" ? "internal research file" : "public search result snippet",
    jobId: job.id,
  });
  await repo.insertEvidence({
    companyId: company.id,
    sourceId: source.id,
    claimType: "discovery_source",
    claimText: `Discovered via ${job.filters.provider}${cand.sourceUrl ? ` at ${cand.sourceUrl}` : ""}.`,
    excerpt: cand.description ? cand.description.slice(0, 400) : null,
    observedAt: source.accessedAt,
    confidence: 70,
  });

  const scored = await scoreAndLink(repo, brand, job, company, cand, flags);
  return {
    kind: scored.needsReview ? "needs_review" : "found",
    companyId: company.id,
    reason: scored.needsReview ? scored.reviewReason : null,
    identity,
  };
}

async function scoreAndLink(
  repo: Repository,
  brand: Brand,
  job: DiscoveryJob,
  company: { id: string } & NewCompany,
  cand: RawCandidate,
  initialFlags: string[],
): Promise<{ needsReview: boolean; reviewReason: string | null }> {
  const flags = [...initialFlags];
  const snippets: string[] = [];
  let websiteReachable: boolean | null = null;
  let evidenceCount = 1; // discovery source evidence

  // ── Website evidence: fetch homepage (robots-aware, honest UA) ──
  const { getEnv } = await import("@/env");
  if (company.website && getEnv().DISCOVERY_SKIP_WEBSITE_FETCH) {
    flags.push("website_check_skipped");
    websiteReachable = null;
  } else if (company.website) {
    const fetched = await politeFetch(company.website);
    websiteReachable = fetched.ok;
    const src = await repo.insertSource({
      provider: "website_fetch",
      sourceUrl: fetched.finalUrl,
      title: fetched.title,
      sourceType: "company_website",
      usageRights: "public page; robots.txt honored",
      jobId: job.id,
    });
    if (fetched.ok) {
      evidenceCount += 1;
      if (fetched.title) snippets.push(fetched.title);
      if (fetched.metaDescription) snippets.push(fetched.metaDescription);
      if (fetched.textSnippet) snippets.push(fetched.textSnippet.slice(0, 1200));
      await repo.insertEvidence({
        companyId: company.id, sourceId: src.id, claimType: "website_reachable",
        claimText: `Website ${company.website} responded HTTP ${fetched.status}.`,
        excerpt: fetched.title ?? fetched.metaDescription,
        observedAt: fetched.fetchedAt, confidence: 90,
      });
      // Optional AI claim extraction (only from retrieved text, with excerpts).
      const ai = getAiProvider();
      if (ai.name !== "none" && ai.isConfigured() && fetched.textSnippet) {
        try {
          const claims = await ai.extractClaims({
            url: fetched.finalUrl, pageTitle: fetched.title,
            pageText: fetched.textSnippet, companyName: company.displayName,
            brandId: brand.id,
          });
          await repo.recordProviderUsage(`ai:${ai.name}`, 1);
          for (const claim of claims) {
            evidenceCount += 1;
            await repo.insertEvidence({
              companyId: company.id, sourceId: src.id,
              claimType: `ai:${claim.claimType}`,
              claimText: claim.claimText, excerpt: claim.excerpt,
              observedAt: fetched.fetchedAt, confidence: claim.confidence,
            });
            snippets.push(claim.claimText);
            // Fill unknown company fields from AI claims (never overwrite known facts).
            if (claim.claimType === "country" && !company.countryCode) {
              const m = claim.claimText.match(/\b([A-Z]{2})\b/);
              if (m && isValidCountryCode(m[1]!)) {
                company.countryCode = m[1]!;
                await repo.updateCompany(brand.id, company.id, { countryCode: m[1]! }, null);
              }
            }
          }
        } catch (err) {
          flags.push("ai_extraction_failed");
          await repo.insertAuditEvent({
            actorId: null, brandId: brand.id, entity: "company", entityId: company.id,
            action: "ai_extraction_failed",
            metadata: { error: err instanceof Error ? err.message : String(err) },
          });
        }
      }
    } else {
      flags.push(fetched.blockedByRobots ? "blocked_by_robots" : "website_unreachable");
      await repo.insertEvidence({
        companyId: company.id, sourceId: src.id, claimType: "website_unreachable",
        claimText: `Website ${company.website} could not be retrieved: ${fetched.error ?? "unknown error"}.`,
        excerpt: null, observedAt: fetched.fetchedAt, confidence: 80,
      });
    }
  } else {
    flags.push("no_website");
  }

  // Conflicting country: discovery said X, but candidate country disagrees with filter.
  if (cand.countryCode && company.countryCode && cand.countryCode.toUpperCase() !== company.countryCode.toUpperCase()) {
    flags.push("conflicting_country");
  }

  // ── Fit scoring (deterministic, reproducible) ──
  // When the job targets a specific ICP segment, score against that
  // segment's own definition instead of the brand's default targetConfig
  // (see fitScore.ts) - this is what makes defining a segment actually
  // change which companies qualify, instead of being pure bookkeeping.
  const segment = job.filters.icpSegmentId
    ? await repo.getIcpSegment(brand.id, job.filters.icpSegmentId)
    : null;
  const explanation = computeFitScore({
    company: {
      displayName: company.displayName, countryCode: company.countryCode ?? null,
      industry: company.industry ?? null, description: company.description ?? null,
      buyerType: company.buyerType ?? null, buyingSignal: company.buyingSignal ?? null,
    },
    brand,
    evidenceSnippets: snippets,
    evidenceCount,
    websiteReachable,
    ...(segment ? { segment } : {}),
  });

  // fit-1.1.0: the buyer-relevance gate routes capped companies to review —
  // a human (or later the AI qualifier) must confirm buyer credibility.
  const gated = explanation.gate?.applied ?? false;
  if (gated) flags.push("buyer_relevance_gate");
  const hardFlag =
    flags.includes("website_unreachable") || flags.includes("no_website") || flags.includes("generic_platform_url");
  const needsReview = hardFlag || gated || explanation.confidence < 40;
  const reviewReason = needsReview
    ? hardFlag
      ? `flagged: ${flags.join(", ")}`
      : gated
        ? `buyer relevance gate: ${explanation.gate?.reason ?? "capped"}`
        : `low confidence (${explanation.confidence})`
    : null;

  await repo.upsertBrandCompany({
    brandId: brand.id,
    companyId: company.id,
    status: needsReview ? "needs_review" : "new",
    fitScore: explanation.total,
    confidence: explanation.confidence,
    scoreExplanation: explanation,
    flags,
    notes: null,
  });
  // Phase C: append the six-dimension qualification history row (fit-1.1.0
  // mapped deterministically; contact/commercial dimensions stay null).
  const { mapFitScoreToQualification, toNewQualificationScore } = await import("@/server/scoring/qualification");
  await repo.recordQualificationScore(
    toNewQualificationScore(brand.id, company.id, mapFitScoreToQualification(explanation), segment?.id ?? null),
  );
  return { needsReview, reviewReason };
}

/** Run one discovery job to completion. Throws on provider-level failure. */
export async function runDiscoveryJob(jobId: string): Promise<PipelineCounts> {
  const repo = getRepository();
  const job = await repo.getJob(jobId);
  if (!job) throw new Error(`job ${jobId} not found`);
  if (job.status !== "running") throw new Error(`job ${jobId} is not running (status=${job.status})`);
  const brand = await repo.getBrand(job.brandId);
  if (!brand) throw new Error(`brand ${job.brandId} not found`);

  const counts: PipelineCounts = { found: 0, accepted: 0, duplicate: 0, rejected: 0, needsReview: 0 };

  const provider = getSearchProvider(job.filters.provider);
  if (!provider) throw new Error(`unknown provider "${job.filters.provider}"`);
  if (!provider.isConfigured()) {
    throw new Error(provider.setupHint() ?? `provider "${provider.name}" not configured`);
  }

  const candidates = await provider.search({
    jobId: job.id,
    filters: job.filters,
    limit: job.requestedCount,
    recordUsage: (p, calls) => repo.recordProviderUsage(p, calls),
  });

  for (const cand of candidates) {
    const identity = identityKey(normalizeDomain(cand.website), cand.name, cand.countryCode);
    try {
      const outcome = await upsertCandidate(repo, brand, job, cand);
      // Idempotency: same identity twice in one job is recorded once.
      const recorded = await repo.insertJobResult({
        jobId: job.id, companyId: outcome.companyId,
        outcome: outcome.kind, reason: outcome.reason, identityKey: identity,
      });
      if (!recorded) {
        counts.duplicate += 1; // already processed this identity in this job
        continue;
      }
      if (outcome.kind === "found") { counts.found += 1; counts.accepted += 1; }
      else if (outcome.kind === "duplicate") { counts.found += 1; counts.duplicate += 1; }
      else if (outcome.kind === "needs_review") { counts.found += 1; counts.needsReview += 1; }
      else counts.rejected += 1;
    } catch (err) {
      // A single bad candidate must not crash the job (PRD §11).
      const reason = err instanceof Error ? err.message.slice(0, 300) : "processing error";
      await repo.insertJobResult({ jobId: job.id, companyId: null, outcome: "rejected", reason, identityKey: identity });
      counts.rejected += 1;
    }
  }

  await repo.completeJob(job.id, counts);
  await repo.insertAuditEvent({
    actorId: null, brandId: brand.id, entity: "discovery_job", entityId: job.id,
    action: "complete", metadata: { ...counts },
  });
  return counts;
}
