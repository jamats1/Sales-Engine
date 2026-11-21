"use client";

import { useActionState } from "react";
import { analyzeBusinessWebsiteAction, type AnalyzeBusinessState } from "@/server/business-actions";
import { createIcpSegmentAction } from "@/server/actions";
import type { Brand } from "@/server/db/types";
import type { RecommendedSegment } from "@/server/ai/business-intelligence";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";

export function AnalyzeBusinessPanel({ brand }: { brand: Brand }) {
  const initial: AnalyzeBusinessState = { error: null, analysis: brand.businessProfile?.aiAnalysis ?? null };
  const [state, formAction, pending] = useActionState(analyzeBusinessWebsiteAction, initial);
  const a = state.analysis;

  return (
    <div className="space-y-3">
      <form action={formAction}>
        <input type="hidden" name="brandId" value={brand.id} />
        <Button type="submit" disabled={pending}>
          {pending ? "Analyzing…" : "Analyze business with AI"}
        </Button>
      </form>
      {state.error && <p className="text-sm text-red-600">{state.error}</p>}

      {a && (
        <div className="space-y-3 text-sm">
          <p className="text-xs text-muted-foreground">
            Last analyzed {new Date(a.analyzedAt).toLocaleString()} via &quot;{a.providerName}&quot; · source: {a.sourceUrl}
          </p>

          {!a.fetchOk && (
            <p className="rounded-md border border-amber-300 bg-amber-50 p-2 text-amber-800 dark:border-amber-900 dark:bg-amber-950 dark:text-amber-300">
              Could not reach {a.sourceUrl}{a.fetchError ? ` (${a.fetchError})` : ""}. You can still fill in the
              business profile manually below — this never blocks activating the business.
            </p>
          )}
          {a.fetchOk && !a.result && (
            <p className="rounded-md border border-amber-300 bg-amber-50 p-2 text-amber-800 dark:border-amber-900 dark:bg-amber-950 dark:text-amber-300">
              The page was reachable, but no AI provider is configured to analyze it. You can still fill in the
              business profile manually below.
            </p>
          )}

          {a.result && (
            <>
              <p>{a.result.summary}</p>

              {a.result.foundFacts.length > 0 && (
                <div className="space-y-1.5">
                  <div className="text-xs font-semibold">Found on the page</div>
                  {a.result.foundFacts.map((f, i) => (
                    <div key={i} className="flex flex-wrap items-baseline gap-1.5">
                      <Badge variant="success">found on page</Badge>
                      <span className="font-medium">{f.field}:</span> {f.value}
                      <em className="text-muted-foreground">&quot;{f.excerpt}&quot;</em>
                    </div>
                  ))}
                </div>
              )}

              <div className="space-y-1.5">
                <div className="text-xs font-semibold">AI recommendation — review before saving</div>
                <div className="flex flex-wrap gap-1.5">
                  {a.result.recommendedProfile.businessModel && (
                    <Badge variant="secondary">model: {a.result.recommendedProfile.businessModel}</Badge>
                  )}
                  {a.result.recommendedProfile.industries.map((v) => (
                    <Badge key={v} variant="secondary">{v}</Badge>
                  ))}
                  {a.result.recommendedProfile.targetCountries.map((v) => (
                    <Badge key={v} variant="secondary">{v}</Badge>
                  ))}
                </div>
                {a.result.recommendedProfile.description && (
                  <p className="text-muted-foreground">{a.result.recommendedProfile.description}</p>
                )}
              </div>

              {a.result.recommendedSegments.length > 0 && (
                <div className="space-y-2">
                  <div className="text-xs font-semibold">Suggested ICP segments</div>
                  {a.result.recommendedSegments.map((seg, i) => (
                    <CreateSegmentFromRecommendation key={i} brandId={brand.id} segment={seg} />
                  ))}
                </div>
              )}
            </>
          )}
        </div>
      )}
    </div>
  );
}

function CreateSegmentFromRecommendation({ brandId, segment }: { brandId: string; segment: RecommendedSegment }) {
  const [state, formAction, pending] = useActionState(createIcpSegmentAction, { error: null as string | null });
  return (
    <form action={formAction} className="rounded-md border p-2">
      <input type="hidden" name="brandId" value={brandId} />
      <input type="hidden" name="name" value={segment.name} />
      <input type="hidden" name="description" value={segment.description} />
      <input type="hidden" name="countries" value={segment.countries.join(", ")} />
      <input type="hidden" name="industries" value={segment.industries.join(", ")} />
      <input type="hidden" name="subIndustries" value={segment.subIndustries.join(", ")} />
      <input type="hidden" name="companyTypes" value={segment.companyTypes.join(", ")} />
      <input type="hidden" name="companySizes" value={segment.companySizes.join(", ")} />
      <input type="hidden" name="buyerProfiles" value={segment.buyerProfiles.join(", ")} />
      <input type="hidden" name="productCategories" value={segment.productCategories.join(", ")} />
      <input type="hidden" name="exclusionCriteria" value={segment.exclusionCriteria.join(", ")} />
      <div className="text-sm font-medium">{segment.name}</div>
      {segment.rationale && <div className="text-xs text-muted-foreground">{segment.rationale}</div>}
      <div className="mt-1.5 flex items-center gap-2">
        <Button size="sm" variant="outline" type="submit" disabled={pending}>
          {pending ? "Creating…" : "Create this segment"}
        </Button>
        {state.error && <span className="text-xs text-destructive">{state.error}</span>}
      </div>
    </form>
  );
}
