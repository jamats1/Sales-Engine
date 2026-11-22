import type { CompanyDetail, NewCompanyProductMatch, Product, ProductMatchClassification } from "@/server/db/types";

/**
 * Deterministic, zero-AI-call product-to-company matcher (Phase 7, Task 2).
 * Keyword overlap only — never infers purchasing intent from a single
 * loosely-related mention (the brief's explicit warning): one matched
 * keyword tops out at "possible fit, needs investigation", never "strong
 * fit". Two or more distinct keyword matches are required to call it strong.
 *
 * Deliberately separate from `./engine.ts`, which is the unrelated
 * manufacturer-capability/supplier-sourcing matcher (Stage 3d) used by the
 * `/matching` page for Huanda's China-sourcing business.
 */
function buildCorpus(detail: CompanyDetail): string {
  const parts = [
    detail.industry, detail.description, detail.buyerType, detail.buyingSignal,
    ...detail.evidence.flatMap((e) => [e.claimText, e.excerpt]),
    ...detail.brand.flags,
  ];
  return parts.filter((p): p is string => !!p).join(" \n ").toLowerCase();
}

function scoreProduct(corpus: string, product: Product & { matchKeywords: string[] }, isDistributor: boolean) {
  const matched = product.matchKeywords.filter((kw) => corpus.includes(kw.toLowerCase()));
  let score = Math.min(100, matched.length * 32);
  if (isDistributor && matched.length > 0) score = Math.min(100, score + 10);
  const classification: ProductMatchClassification = score >= 60 ? "strong_fit" : score >= 30 ? "possible_fit" : "no_fit";
  return { matched, score, classification };
}

export function matchCompanyToProducts(
  detail: CompanyDetail,
  products: (Product & { matchKeywords: string[] })[],
): NewCompanyProductMatch[] {
  const corpus = buildCorpus(detail);
  const isDistributor = detail.buyerType === "distributor";

  return products.map((product) => {
    const { matched, score, classification } = scoreProduct(corpus, product, isDistributor);

    let reasoning: string;
    if (matched.length === 0) {
      reasoning = `No evidence connects this company's recorded activity to "${product.category}". Nothing in its industry, description, or collected evidence mentions this category or its typical applications.`;
    } else {
      const basis = isDistributor
        ? `As a distributor/supplier, this is read as a resale opportunity, not confirmed end-use.`
        : `Read as a potential direct-use match based on the company's own described activity.`;
      reasoning = `Matched on: ${matched.join(", ")}. ${basis}`;
    }

    const recommendedApproach =
      classification === "strong_fit"
        ? isDistributor
          ? `Approach as a potential reseller for "${product.category}" — propose dealer/distributor terms and send the relevant catalog.`
          : `Approach as a direct buyer for "${product.category}" — the match is backed by their own stated activity.`
        : classification === "possible_fit"
          ? `Needs more research before outreach — plausible relevance to "${product.category}" but not yet confirmed by strong evidence.`
          : null;

    return {
      brandId: detail.brand.brandId,
      companyId: detail.id,
      productId: product.id,
      classification,
      matchScore: score,
      reasoning,
      recommendedApproach,
    };
  });
}
