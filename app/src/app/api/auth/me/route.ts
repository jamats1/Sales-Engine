import { NextResponse } from "next/server";
import { getSessionUser, getActiveBrandId } from "@/server/auth/session";
import { getRepository } from "@/server/db";

/** Current session + brand memberships (used by clients and e2e tests). */
export async function GET() {
  const user = await getSessionUser();
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const repo = getRepository();
  const brands = await repo.getUserBrands(user.id);
  const activeBrandId = await getActiveBrandId(user.id);
  return NextResponse.json({
    user,
    activeBrandId,
    brands: brands.map((b) => ({ id: b.id, slug: b.slug, name: b.name, role: b.role })),
  });
}
