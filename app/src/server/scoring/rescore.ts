import type { Brand, Repository } from "@/server/db/types";
import { computeFitScore } from "@/server/scoring/fitScore";

/**
 * Recomputes fit scores for every company in a brand using the brand's
 * CURRENT scoringConfig weights (PRD §7.2: scores must be reproducible from
 * stored input/configuration). Existing status and notes are preserved —
 * re-scoring never overrides a human review decision.
 *
 * Inputs are rebuilt from stored data only:
 *  - company fields (industry, description, buyerType, buyingSignal, country)
 *  - evidence excerpts (stand in for the original homepage snippets)
 *  - evidence count and website reachability derived from stored flags
 */
export async function rescoreBrand(repo: Repository, brand: Brand): Promise<{ rescored: number }> {
  const { items } = await repo.listBrandCompanies(brand.id, { limit: 10000 });
  let rescored = 0;

  for (const item of items) {
    const detail = await repo.getCompanyDetail(brand.id, item.id);
    if (!detail) continue;

    const snippets = detail.evidence
      .filter((e) => e.claimType === "website_reachable" && e.excerpt)
      .map((e) => e.excerpt as string);
    const websiteReachable = detail.brand.flags.includes("website_unreachable")
      ? false
      : detail.brand.flags.includes("no_website") || detail.brand.flags.includes("website_check_skipped")
        ? null
        : detail.evidence.some((e) => e.claimType === "website_reachable")
          ? true
          : null;

    // Preserve this company's existing ICP-segment association (if its
    // last qualification was scored against one) so a brand-wide rescore
    // doesn't silently replace a segment-specific score with a generic
    // one - it recomputes against the SAME segment's current definition.
    const previous = await repo.getLatestQualificationScore(brand.id, detail.id);
    const segment = previous?.icpSegmentId
      ? await repo.getIcpSegment(brand.id, previous.icpSegmentId)
      : null;
    const explanation = computeFitScore({
      company: {
        displayName: detail.displayName,
        countryCode: detail.countryCode ?? null,
        industry: detail.industry ?? null,
        description: detail.description ?? null,
        buyerType: detail.buyerType ?? null,
        buyingSignal: detail.buyingSignal ?? null,
      },
      brand,
      evidenceSnippets: snippets,
      evidenceCount: detail.evidence.length,
      websiteReachable,
      ...(segment ? { segment } : {}),
    });

    await repo.upsertBrandCompany({
      brandId: brand.id,
      companyId: detail.id,
      status: detail.brand.status, // preserved — human decisions win
      fitScore: explanation.total,
      confidence: explanation.confidence,
      scoreExplanation: explanation,
      flags: detail.brand.flags,
      notes: null, // COALESCE keeps existing notes
    });
    // Phase C: also append the six-dimension qualification history row
    // (fit-1.1.0 mapped deterministically; contact/commercial stay null).
    const { mapFitScoreToQualification, toNewQualificationScore } = await import("./qualification");
    await repo.recordQualificationScore(
      toNewQualificationScore(brand.id, detail.id, mapFitScoreToQualification(explanation), segment?.id ?? null),
    );
    rescored += 1;
  }

  await repo.insertAuditEvent({
    actorId: null,
    brandId: brand.id,
    entity: "brand",
    entityId: brand.id,
    action: "rescore",
    metadata: { rescored, weights: brand.scoringConfig.weights },
  });

  return { rescored };
}
