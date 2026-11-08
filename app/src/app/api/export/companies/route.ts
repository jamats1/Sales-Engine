import { NextRequest, NextResponse } from "next/server";
import Papa from "papaparse";
import { requireActionContext } from "@/server/guard";
import { getRepository } from "@/server/db";
import type { CompanyListQuery, CompanyStatus } from "@/server/db/types";

/** CSV export of the current brand's companies (honors list filters). */
export async function GET(req: NextRequest) {
  let ctx;
  try {
    ctx = await requireActionContext();
  } catch {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  const sp = req.nextUrl.searchParams;
  const query: CompanyListQuery = {
    q: sp.get("q") || undefined,
    status: (sp.get("status") as CompanyStatus | null) || undefined,
    country: sp.get("country") || undefined,
    industry: sp.get("industry") || undefined,
    sort: "updated",
    dir: "desc",
    limit: 1000,
    offset: 0,
  };
  const repo = getRepository();
  const { items } = await repo.listBrandCompanies(ctx.brand.id, query);
  const rows = items.map((c) => ({
    name: c.displayName,
    website: c.website ?? "",
    domain: c.normalizedDomain ?? "",
    country_code: c.countryCode ?? "",
    industry: c.industry ?? "",
    buyer_type: c.buyerType ?? "",
    buying_signal: c.buyingSignal ?? "",
    status: c.brandStatus,
    fit_score: c.fitScore ?? "",
    confidence: c.confidence ?? "",
    flags: c.flags.join(";"),
    description: (c.description ?? "").replace(/\s+/g, " ").trim(),
    updated_at: c.updatedAt,
  }));
  const csv = Papa.unparse(rows);
  await repo.insertAuditEvent({
    actorId: ctx.user.id, brandId: ctx.brand.id, entity: "export", entityId: null,
    action: "csv_export", metadata: { rows: rows.length, filters: query },
  });
  return new NextResponse(csv, {
    headers: {
      "content-type": "text/csv; charset=utf-8",
      "content-disposition": `attachment; filename="${ctx.brand.slug}-companies-${new Date().toISOString().slice(0, 10)}.csv"`,
    },
  });
}
