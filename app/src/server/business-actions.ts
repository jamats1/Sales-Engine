"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { requireActionContext } from "@/server/guard";
import { getRepository } from "@/server/db";
import {
  BUSINESS_MODELS,
  businessProfileSchema,
  slugifyBusinessName,
  type BusinessProfile,
} from "@/server/business-profile";

/**
 * Business Management actions (multi-business architecture).
 * Every action requires an authenticated session AND the admin role in the
 * active business workspace. Roles come from memberships (unchanged model);
 * allowlist membership alone never grants admin.
 */

async function requireBusinessAdmin() {
  const ctx = await requireActionContext();
  if (ctx.brand.role !== "admin") throw new Error("Administrator role required.");
  return ctx;
}

const emptyTargetConfig = {
  positioning: "", geography: "", defaultCountries: [], industries: [],
  buyerTypes: [], industryKeywords: [], buyerKeywords: [], signalKeywords: [],
};

const defaultWeights = { industry: 30, buyerRole: 25, sourcing: 20, signal: 15, geography: 10 };

function asLines(v: FormDataEntryValue | null): string[] {
  return String(v ?? "")
    .split(/\r?\n/)
    .map((s) => s.trim())
    .filter(Boolean);
}

const createBusinessSchema = z.object({
  name: z.string().trim().min(2, "Business name is required.").max(80),
  domain: z.string().trim().max(120).optional().or(z.literal("")),
  description: z.string().trim().max(2000).optional(),
  businessModel: z.string().trim().max(60).optional(),
});

export async function createBusinessAction(
  _prev: { error: string | null; id?: string },
  formData: FormData,
): Promise<{ error: string | null; id?: string }> {
  const ctx = await requireBusinessAdmin();
  const parsed = createBusinessSchema.safeParse({
    name: formData.get("name"),
    domain: formData.get("domain"),
    description: formData.get("description"),
    businessModel: formData.get("businessModel"),
  });
  if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? "Invalid input." };

  const repo = getRepository();
  const base = slugifyBusinessName(parsed.data.name);
  if (!base) return { error: "Business name must contain letters or digits." };

  let slug = base;
  for (let i = 2; await repo.getBrand(slug); i += 1) {
    slug = `${base}-${i}`;
    if (i > 50) return { error: "Could not allocate a unique business slug." };
  }

  const profile: BusinessProfile = businessProfileSchema.parse({
    businessModel: parsed.data.businessModel || undefined,
    description: parsed.data.description || undefined,
  });

  const id = await repo.upsertBrand({
    slug,
    name: parsed.data.name,
    domain: parsed.data.domain || null,
    active: true,
    targetConfig: { ...emptyTargetConfig },
    scoringConfig: { weights: { ...defaultWeights } },
    businessProfile: profile,
  });
  // The creator becomes admin of the new business so it is not orphaned.
  await repo.addMembership(ctx.user.id, id, "admin");

  revalidatePath("/settings/businesses");
  return { error: null, id };
}

export async function updateBusinessBasicsAction(
  brandId: string,
  _prev: { error: string | null },
  formData: FormData,
): Promise<{ error: string | null }> {
  const ctx = await requireBusinessAdmin();
  const name = String(formData.get("name") ?? "").trim();
  if (name.length < 2) return { error: "Business name is required." };
  const repo = getRepository();
  const brand = await repo.getBrand(brandId);
  if (!brand) return { error: "Business not found." };
  const domain = String(formData.get("domain") ?? "").trim() || null;
  await repo.upsertBrand({ ...brand, name, domain });
  await repo.insertAuditEvent({
    actorId: ctx.user.id, brandId, entity: "business", entityId: brandId,
    action: "update_basics", metadata: { name, domain },
  });
  revalidatePath("/settings/businesses");
  revalidatePath(`/settings/businesses/${brandId}`);
  return { error: null };
}

const LIST_FIELDS = [
  "products", "services", "targetCountries", "targetMarkets",
  "targetCustomerCategories", "idealCustomerProfiles", "buyerPersonas",
  "industries", "preferredManufacturers", "preferredSuppliers",
  "competitors", "excludedMarkets", "excludedSectors",
] as const;

export async function updateBusinessProfileAction(
  brandId: string,
  _prev: { error: string | null },
  formData: FormData,
): Promise<{ error: string | null }> {
  const ctx = await requireBusinessAdmin();
  const repo = getRepository();
  const brand = await repo.getBrand(brandId);
  if (!brand) return { error: "Business not found." };

  const raw: Record<string, unknown> = {
    businessModel: String(formData.get("businessModel") ?? "").trim() || undefined,
    description: String(formData.get("description") ?? "").trim() || undefined,
    logoUrl: String(formData.get("logoUrl") ?? "").trim() || undefined,
    productSpecifications: String(formData.get("productSpecifications") ?? "").trim() || undefined,
    regulatoryNotes: String(formData.get("regulatoryNotes") ?? "").trim() || undefined,
    commercialObjectives: String(formData.get("commercialObjectives") ?? "").trim() || undefined,
  };
  for (const key of LIST_FIELDS) raw[key] = asLines(formData.get(key));

  const parsed = businessProfileSchema.safeParse(raw);
  if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? "Invalid profile." };
  await repo.updateBusinessProfile(brandId, parsed.data);
  await repo.insertAuditEvent({
    actorId: ctx.user.id, brandId, entity: "business", entityId: brandId,
    action: "update_profile", metadata: { fieldsChanged: Object.keys(parsed.data) },
  });

  revalidatePath("/settings/businesses");
  revalidatePath(`/settings/businesses/${brandId}`);
  return { error: null };
}

export async function setBusinessActiveAction(
  brandId: string,
  active: boolean,
): Promise<{ error: string | null }> {
  const ctx = await requireBusinessAdmin();
  const repo = getRepository();
  const brand = await repo.getBrand(brandId);
  if (!brand) return { error: "Business not found." };
  await repo.upsertBrand({ ...brand, active });
  await repo.insertAuditEvent({
    actorId: ctx.user.id, brandId, entity: "business", entityId: brandId,
    action: active ? "activate" : "deactivate", metadata: {},
  });
  revalidatePath("/settings/businesses");
  return { error: null };
}

export { BUSINESS_MODELS };
