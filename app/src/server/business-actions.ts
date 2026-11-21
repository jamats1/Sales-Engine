"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { requireActionContext } from "@/server/guard";
import { getRepository } from "@/server/db";
import {
  businessProfileSchema,
  slugifyBusinessName,
  type BusinessProfile,
  type StoredBusinessAnalysis,
} from "@/server/business-profile";
import { getAiProvider } from "@/server/ai/registry";
import { politeFetch } from "@/server/fetch/polite-fetch";
import { analyzeBusinessWebsiteViaCompletion } from "@/server/ai/business-intelligence";

/**
 * Business Management actions (multi-business architecture).
 * Every action requires an authenticated session AND the admin role in the
 * active business workspace. Roles come from memberships (unchanged model);
 * allowlist membership alone never grants admin.
 */

/**
 * Verifies the caller is an admin of the SPECIFIC business being acted on -
 * not just an admin of whichever business happens to be active in their
 * session right now. Every one of these actions receives the target
 * brandId from the client (a hidden form field / direct argument), and
 * without this check a legitimate admin of Brand A could edit, rewrite the
 * scoring config of, or deactivate Brand B just by visiting the URL for
 * Brand B's settings page - which the app's own Business Management list
 * already renders a link to for every business in the system, regardless
 * of membership. Mirrors the membership check switchBrandAction already
 * uses (src/server/actions.ts) for the same reason.
 *
 * Deliberately checks repo.getUserMembership(brandId) directly rather than
 * ctx.brands: ctx.brands (requireActionContext -> getUserBrands) only ever
 * returns ACTIVE brands (by design, for the workspace switcher). Using it
 * here would mean a paused business's own admin gets "You are not a member
 * of that business" on every action for it - including the one action
 * (setBusinessActiveAction, below) that could resume it. Real bug this
 * surfaced during testing: pausing a business made it permanently stuck,
 * since resuming it is itself one of these admin-gated actions.
 */
export async function requireBusinessAdmin(brandId: string) {
  const ctx = await requireActionContext();
  const repo = getRepository();
  const role = await repo.getUserMembership(ctx.user.id, brandId);
  if (!role) throw new Error("You are not a member of that business.");
  if (role !== "admin") throw new Error("Administrator role required.");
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

/** Strips scheme/"www."/trailing slash so "https://Example.com/" and
 *  "example.com" compare equal. Used only for the duplicate-domain warning
 *  below — never a hard block, since the same real business can
 *  legitimately reuse a domain (e.g. a holding company). */
function normalizeDomain(d: string): string {
  return d.trim().toLowerCase().replace(/^https?:\/\//, "").replace(/^www\./, "").replace(/\/+$/, "");
}

export async function createBusinessAction(
  _prev: { error: string | null; id?: string; warning?: string | null },
  formData: FormData,
): Promise<{ error: string | null; id?: string; warning?: string | null }> {
  // Creating a brand-new business has no existing target brandId to check
  // membership against - unlike the other actions in this file, which all
  // operate on a specific existing business and need requireBusinessAdmin's
  // membership check. Being an admin of the caller's own active workspace
  // is the existing, correct bar for "may create another workspace."
  const ctx = await requireActionContext();
  if (ctx.brand.role !== "admin") throw new Error("Administrator role required.");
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

  let warning: string | null = null;
  if (parsed.data.domain) {
    const norm = normalizeDomain(parsed.data.domain);
    const existing = (await repo.listBrands()).find((b) => b.domain && normalizeDomain(b.domain) === norm);
    if (existing) warning = `"${existing.name}" already uses this domain. Continuing is fine if this is intentional.`;
  }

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
  return { error: null, id, warning };
}

export async function updateBusinessBasicsAction(
  _prev: { error: string | null },
  formData: FormData,
): Promise<{ error: string | null }> {
  const brandId = String(formData.get("brandId") ?? "");
  const ctx = await requireBusinessAdmin(brandId);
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
  _prev: { error: string | null },
  formData: FormData,
): Promise<{ error: string | null }> {
  const brandId = String(formData.get("brandId") ?? "");
  const ctx = await requireBusinessAdmin(brandId);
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
    // business_profile is saved as one whole JSON blob (see updateBusinessProfile
    // in both DB drivers) - any key this form doesn't explicitly carry forward
    // would silently disappear on save. This form never edits aiAnalysis (that's
    // analyzeBusinessWebsiteAction's job), so it must pass the existing value
    // through unchanged - same principle as the keepIfEmpty guard below for the
    // list fields, just applied to a field this form has no inputs for at all.
    aiAnalysis: brand.businessProfile?.aiAnalysis ?? null,
  };
  for (const key of LIST_FIELDS) raw[key] = asLines(formData.get(key));

  const parsed = businessProfileSchema.safeParse(raw);
  if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? "Invalid profile." };
  await repo.updateBusinessProfile(brandId, parsed.data);

  // This form used to only write business_profile (descriptive, never read
  // by scoring) while the real scoring inputs (targetConfig) had no edit UI
  // anywhere - a real trap where editing "Industries" here looked like it
  // should change targeting but silently did nothing. Industries and Buyer
  // personas map directly onto existing targetConfig fields the scoring
  // engine actually reads (fitScore.ts); the four keyword lists and target
  // country codes have no equivalent in business_profile at all (they're
  // hand-tuned matching keywords, e.g. "borehole"/"mine" for an industrial
  // sourcing business - nothing here could safely derive them), so they're
  // their own fields below, defaulting to whatever is already live rather
  // than ever being guessed or silently dropped. positioning/geography are
  // untouched - this form doesn't manage them, and scoring never reads them.
  //
  // An empty submission for industries/buyerTypes keeps the existing value
  // rather than clearing it - both real businesses today have an empty
  // business_profile (it was never filled in), so their first save on this
  // page would otherwise wipe out real, hand-tuned targeting data the
  // moment anyone saved anything here. The UI's defaultValue already
  // carries the current value forward on every real submission, but this
  // is the backstop that holds even if a future form or caller doesn't.
  // A deliberate clear is still possible - just not a plain missing field.
  const keepIfEmpty = (submitted: string[], existing: string[]) => (submitted.length > 0 ? submitted : existing);
  const targetConfig = {
    ...brand.targetConfig,
    industries: keepIfEmpty(parsed.data.industries, brand.targetConfig.industries),
    buyerTypes: keepIfEmpty(parsed.data.buyerPersonas, brand.targetConfig.buyerTypes),
    defaultCountries: keepIfEmpty(
      asLines(formData.get("scoringCountries")).map((s) => s.toUpperCase()), brand.targetConfig.defaultCountries,
    ),
    industryKeywords: keepIfEmpty(asLines(formData.get("scoringIndustryKeywords")), brand.targetConfig.industryKeywords),
    buyerKeywords: keepIfEmpty(asLines(formData.get("scoringBuyerKeywords")), brand.targetConfig.buyerKeywords),
    signalKeywords: keepIfEmpty(asLines(formData.get("scoringSignalKeywords")), brand.targetConfig.signalKeywords),
    negativeKeywords: keepIfEmpty(asLines(formData.get("scoringNegativeKeywords")), brand.targetConfig.negativeKeywords ?? []),
  };
  await repo.updateBrandConfigs(brandId, targetConfig, brand.scoringConfig);

  await repo.insertAuditEvent({
    actorId: ctx.user.id, brandId, entity: "business", entityId: brandId,
    action: "update_profile", metadata: { fieldsChanged: Object.keys(parsed.data), targetConfigUpdated: true },
  });

  revalidatePath("/settings/businesses");
  revalidatePath(`/settings/businesses/${brandId}`);
  return { error: null };
}

export async function setBusinessActiveAction(
  brandId: string,
  active: boolean,
): Promise<{ error: string | null }> {
  const ctx = await requireBusinessAdmin(brandId);
  const repo = getRepository();
  const brand = await repo.getBrand(brandId);
  if (!brand) return { error: "Business not found." };
  await repo.upsertBrand({ ...brand, active });
  await repo.insertAuditEvent({
    actorId: ctx.user.id, brandId, entity: "business", entityId: brandId,
    action: active ? "activate" : "deactivate", metadata: {},
  });
  revalidatePath("/settings/businesses");
  revalidatePath(`/settings/businesses/${brandId}`);
  return { error: null };
}

export interface AnalyzeBusinessState {
  error: string | null;
  analysis: StoredBusinessAnalysis | null;
}

/**
 * "Analyze Business with AI": reads the business's own website (politeFetch
 * - the same fetcher used for prospect research, never throws) and, if a
 * fact-finding/summary AI provider is configured, turns it into a reviewable
 * summary. Both failure modes (site unreachable vs. no AI provider) must
 * degrade to a clear message rather than ever blocking onboarding - the rest
 * of the business profile form stays fully usable either way.
 */
export async function analyzeBusinessWebsiteAction(
  _prev: AnalyzeBusinessState,
  formData: FormData,
): Promise<AnalyzeBusinessState> {
  const brandId = String(formData.get("brandId") ?? "");
  const ctx = await requireBusinessAdmin(brandId);
  const repo = getRepository();
  const brand = await repo.getBrand(brandId);
  if (!brand) return { error: "Business not found.", analysis: null };
  if (!brand.domain) return { error: "Add a website domain above, then analyze.", analysis: null };

  const url = /^https?:\/\//i.test(brand.domain) ? brand.domain : `https://${brand.domain}`;
  const fetched = await politeFetch(url);

  let result = null;
  const ai = getAiProvider();
  if (fetched.ok && fetched.textSnippet && ai.name !== "none" && ai.isConfigured()) {
    try {
      result = await analyzeBusinessWebsiteViaCompletion(
        (args) => ai.complete(args),
        { url: fetched.finalUrl, pageTitle: fetched.title, pageText: fetched.textSnippet, businessName: brand.name },
      );
    } catch {
      result = null; // AI/provider error must never block onboarding
    }
  }

  const analysis: StoredBusinessAnalysis = {
    analyzedAt: new Date().toISOString(),
    sourceUrl: fetched.finalUrl,
    providerName: ai.name,
    fetchOk: fetched.ok,
    fetchError: fetched.error,
    result,
  };
  const updatedProfile = businessProfileSchema.parse({ ...brand.businessProfile, aiAnalysis: analysis });
  await repo.updateBusinessProfile(brandId, updatedProfile);
  await repo.insertAuditEvent({
    actorId: ctx.user.id, brandId, entity: "business", entityId: brandId,
    action: "ai_analyze", metadata: { fetchOk: fetched.ok, aiResult: result ? "received" : "none" },
  });
  revalidatePath(`/settings/businesses/${brandId}`);
  return { error: null, analysis };
}
