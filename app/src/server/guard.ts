import { redirect } from "next/navigation";
import { getActiveBrandId, getSessionUser } from "@/server/auth/session";
import { getRepository } from "@/server/db";
import type { BrandWithRole, SessionUser } from "@/server/db/types";

export interface AppContext {
  user: SessionUser;
  brand: BrandWithRole;
  brands: BrandWithRole[];
}

/**
 * Server-side authorization guard for all protected pages/actions.
 * Verifies the session AND the user's membership in the active brand.
 */
export async function requireAppContext(): Promise<AppContext> {
  const user = await getSessionUser();
  if (!user) redirect("/login");
  const repo = getRepository();
  const brands = await repo.getUserBrands(user.id);
  if (brands.length === 0) {
    redirect("/login?error=no_brand_access");
  }
  const activeBrandId = await getActiveBrandId(user.id);
  const brand = brands.find((b) => b.id === activeBrandId) ?? brands[0]!;
  return { user, brand, brands };
}

/** For server actions: same check, but throws instead of redirecting. */
export async function requireActionContext(): Promise<AppContext> {
  const user = await getSessionUser();
  if (!user) throw new Error("Unauthorized");
  const repo = getRepository();
  const brands = await repo.getUserBrands(user.id);
  if (brands.length === 0) throw new Error("No brand access");
  const activeBrandId = await getActiveBrandId(user.id);
  const brand = brands.find((b) => b.id === activeBrandId) ?? brands[0]!;
  return { user, brand, brands };
}
