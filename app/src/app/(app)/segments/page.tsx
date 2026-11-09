import { requireAppContext } from "@/server/guard";
import { getRepository } from "@/server/db";
import { setSegmentActiveAction } from "@/server/actions";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { formatDate } from "@/lib/utils";
import { SegmentForm } from "./segment-form";

export const dynamic = "force-dynamic";

const LIST_FIELDS: { key: "countries" | "industries" | "subIndustries" | "companyTypes" | "companySizes" | "buyerProfiles" | "productCategories" | "exclusionCriteria"; label: string }[] = [
  { key: "countries", label: "Countries" },
  { key: "industries", label: "Industries" },
  { key: "subIndustries", label: "Sub-industries" },
  { key: "companyTypes", label: "Company types" },
  { key: "companySizes", label: "Company sizes" },
  { key: "buyerProfiles", label: "Buyer profiles" },
  { key: "productCategories", label: "Product categories" },
  { key: "exclusionCriteria", label: "Exclusions" },
];

export default async function SegmentsPage() {
  const ctx = await requireAppContext();
  const repo = getRepository();
  const segments = await repo.listIcpSegments(ctx.brand.id, { includeInactive: true });
  const isAdmin = ctx.brand.role === "admin";

  return (
    <div className="space-y-5">
      <div>
        <h1 className="text-xl font-semibold">ICP Segments — {ctx.brand.name}</h1>
        <p className="text-sm text-muted-foreground">
          Independently configurable ideal-customer profiles for this brand. The brand-level
          targeting config (Settings) remains the fallback when no segment applies.
        </p>
      </div>

      {isAdmin && (
        <Card>
          <CardHeader>
            <CardTitle>New segment</CardTitle>
            <CardDescription>Comma-separated lists. Segments are never hardcoded — everything here is data.</CardDescription>
          </CardHeader>
          <CardContent>
            <SegmentForm />
          </CardContent>
        </Card>
      )}

      <div className="grid gap-4 lg:grid-cols-2">
        {segments.length === 0 && (
          <Card>
            <CardContent className="p-6 text-sm text-muted-foreground">
              No segments defined yet. {isAdmin ? "Create the first one above." : "Only brand admins can manage segments."}
            </CardContent>
          </Card>
        )}
        {segments.map((s) => (
          <Card key={s.id}>
            <CardHeader>
              <div className="flex items-start justify-between gap-2">
                <div>
                  <CardTitle className="text-base">{s.name}</CardTitle>
                  {s.description && <CardDescription>{s.description}</CardDescription>}
                </div>
                <div className="flex items-center gap-2">
                  <Badge variant={s.isActive ? "success" : "secondary"}>{s.isActive ? "active" : "inactive"}</Badge>
                  {isAdmin && (
                    <form action={async () => {
                      "use server";
                      const fd = new FormData();
                      fd.set("segmentId", s.id);
                      fd.set("active", String(!s.isActive));
                      await setSegmentActiveAction(fd);
                    }}>
                      <Button size="sm" variant="outline">{s.isActive ? "Deactivate" : "Activate"}</Button>
                    </form>
                  )}
                </div>
              </div>
            </CardHeader>
            <CardContent className="space-y-1.5 text-sm">
              {LIST_FIELDS.map(({ key, label }) =>
                s[key].length > 0 ? (
                  <div key={key} className="flex gap-2">
                    <span className="w-36 shrink-0 text-muted-foreground">{label}</span>
                    <span className="flex flex-wrap gap-1">
                      {s[key].map((v) => <Badge key={v} variant="outline" className="text-[10px]">{v}</Badge>)}
                    </span>
                  </div>
                ) : null,
              )}
              <p className="pt-1 text-xs text-muted-foreground">
                Scoring weights: {s.scoringWeights ? "segment override" : "inherit brand default"} ·
                Updated {formatDate(s.updatedAt)}
              </p>
            </CardContent>
          </Card>
        ))}
      </div>
    </div>
  );
}
