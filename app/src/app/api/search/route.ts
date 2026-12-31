import { NextRequest, NextResponse } from "next/server";
import { requireActionContext } from "@/server/guard";
import { getRepository } from "@/server/db";
import { searchWorkspace } from "@/server/search";

export const dynamic = "force-dynamic";

/**
 * Brand-scoped workspace search for the command palette.
 * GET /api/search?q=<term>  -> { query, results: { companies, contacts, opportunities, threads } }
 */
export async function GET(req: NextRequest) {
  let ctx;
  try {
    ctx = await requireActionContext();
  } catch {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  const rawQuery = req.nextUrl.searchParams.get("q") ?? "";
  if (rawQuery.length > 100) {
    return NextResponse.json({ error: "Query is too long." }, { status: 400 });
  }
  try {
    const results = await searchWorkspace(getRepository(), ctx.brand.id, rawQuery);
    return NextResponse.json(
      { query: rawQuery.trim(), results },
      { headers: { "cache-control": "no-store" } },
    );
  } catch (err) {
    console.error("[api/search] failed:", err instanceof Error ? err.message : err);
    return NextResponse.json({ error: "Search is temporarily unavailable." }, { status: 500 });
  }
}
