import { requireAppContext } from "@/server/guard";
import { getRepository } from "@/server/db";
import { setSegmentActiveAction } from "@/server/actions";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { formatDate } from "@/lib/utils";
import { SegmentForm } from "./segment-form";
import { Target, CheckCircle2, XCircle } from "lucide-react";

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
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-sky-500/15 shadow-sm">
            <Target className="h-5 w-5 text-sky-400" />
          </span>
          <div>
            <h1 className="text-xl font-semibold tracking-tight">ICP Segments</h1>
            <p className="text-sm text-muted-foreground">
              <span className="font-medium tabular-nums">{segments.length}</span> segment{segments.length === 1 ? "" : "s"} in <span className="font-medium">{ctx.brand.name}</span>
            </p>
          </div>
        </div>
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
            <CardContent className="p-10 text-center">
              <Target className="mx-auto mb-2 h-8 w-8 text-muted-foreground/30" />
              <p className="text-sm font-medium text-muted-foreground">No segments defined yet.</p>
              <p className="mt-1 text-xs text-muted-foreground/70">{isAdmin ? "Create the first one above." : "Only brand admins can manage segments."}</p>
            </CardContent>
          </Card>
        )}
        {segments.map((s) => (
          <Card key={s.id}>
            <CardHeader className="border-b px-5 py-3">
              <div className="flex items-start justify-between gap-2">
                <div>
                  <CardTitle className="text-base">{s.name}</CardTitle>
                  {s.description && <CardDescription>{s.description}</CardDescription>}
                </div>
                <div className="flex items-center gap-2">
                  <Badge variant={s.isActive ? "success" : "secondary"} className="text-[11px]">
                    {s.isActive ? <><CheckCircle2 className="mr-1 h-3 w-3" /> active</> : <><XCircle className="mr-1 h-3 w-3" /> inactive</>}
                  </Badge>
                  {isAdmin && (
                    <form action={async () => {
                      "use server";
                      const fd = new FormData();
                      fd.set("segmentId", s.id);
                      fd.set("active", String(!s.isActive));
                      await setSegmentActiveAction(fd);
                    }}>
                      <Button size="sm" variant="outline" className="h-7 text-[11px]">{s.isActive ? "Deactivate" : "Activate"}</Button>
                    </form>
                  )}
                </div>
              </div>
            </CardHeader>
            <CardContent className="space-y-2 p-5 text-sm">
              {LIST_FIELDS.map(({ key, label }) =>
                s[key].length > 0 ? (
                  <div key={key} className="flex gap-2">
                    <span className="w-32 shrink-0 text-[12px] font-medium text-muted-foreground">{label}</span>
                    <span className="flex flex-wrap gap-1">
                      {s[key].map((v) => <Badge key={v} variant="outline" className="text-[10px]">{v}</Badge>)}
                    </span>
                  </div>
                ) : null,
              )}
              <div className="border-t pt-2 text-[11px] text-muted-foreground">
                Scoring weights: {s.scoringWeights ? "segment override" : "inherit brand default"} · Updated {formatDate(s.updatedAt)}
              </div>
            </CardContent>
          </Card>
        ))}
      </div>
    </div>
  );
}
