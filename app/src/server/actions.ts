"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { signIn, signOut, setActiveBrandCookie } from "@/server/auth/session";
import { requireActionContext } from "@/server/guard";
import { getRepository } from "@/server/db";
import { processOneJob } from "@/server/jobs/runner";
import type { CompanyStatus, DiscoveryFilters, ValueBasis } from "@/server/db/types";
import { isValidCountryCode } from "@/lib/countries";
import { getEnv } from "@/env";
import { importContactsFromCsv, importContactsFromXlsx, type ContactImportResult } from "@/server/contacts/csv-import";
import { getAiProvider } from "@/server/ai/registry";
import { requireBusinessAdmin } from "@/server/business-actions";

// ── auth ──────────────────────────────────────────────────────
export async function loginAction(_prev: { error: string | null }, formData: FormData) {
  const email = String(formData.get("email") ?? "").trim();
  const password = String(formData.get("password") ?? "");
  if (!email || !password) return { error: "Email and password are required." };
  const res = await signIn(email, password);
  if (!res.ok) return { error: res.error };
  redirect("/dashboard");
}

export async function logoutAction() {
  await signOut();
  redirect("/login");
}

export async function switchBrandAction(formData: FormData) {
  const ctx = await requireActionContext();
  const brandId = String(formData.get("brandId") ?? "");
  if (!ctx.brands.some((b) => b.id === brandId)) throw new Error("Not a member of that brand");
  await setActiveBrandCookie(brandId);
  revalidatePath("/", "layout");
  redirect("/dashboard");
}

// ── discovery jobs ────────────────────────────────────────────
const jobSchema = z.object({
  provider: z.enum(["csv", "google_cse", "tavily", "wikidata"]),
  geography: z.string().min(1).max(200),
  niche: z.string().max(300).default(""),
  buyerType: z.string().max(200).default(""),
  requestedCount: z.coerce.number().int().min(1).max(500).default(25),
  csvContent: z.string().max(2_000_000).optional(),
  csvFileName: z.string().max(300).optional(),
  icpSegmentId: z.string().uuid().optional().or(z.literal("")),
});

export async function createDiscoveryJobAction(
  _prev: { error: string | null; jobId: string | null },
  formData: FormData,
) {
  const ctx = await requireActionContext();
  if (ctx.brand.role === "sales") return { error: "Your role cannot create discovery jobs.", jobId: null };
  const parsed = jobSchema.safeParse({
    provider: formData.get("provider"),
    geography: formData.get("geography"),
    niche: formData.get("niche"),
    buyerType: formData.get("buyerType"),
    requestedCount: formData.get("requestedCount"),
    csvContent: formData.get("csvContent") || undefined,
    csvFileName: formData.get("csvFileName") || undefined,
    icpSegmentId: formData.get("icpSegmentId") || undefined,
  });
  if (!parsed.success) {
    return { error: parsed.error.issues[0]?.message ?? "Invalid input", jobId: null };
  }
  const d = parsed.data;
  // Geography validation: "worldwide" or comma-separated ISO codes.
  if (d.geography.toLowerCase() !== "worldwide") {
    const codes = d.geography.split(",").map((c) => c.trim().toUpperCase());
    if (!codes.every(isValidCountryCode)) {
      return { error: "Geography must be 'worldwide' or comma-separated ISO country codes (e.g. ZA,NG,KE).", jobId: null };
    }
    d.geography = codes.join(",");
  } else {
    d.geography = "worldwide";
  }
  if (d.provider === "csv" && !d.csvContent?.trim()) {
    return { error: "CSV provider requires a CSV file upload.", jobId: null };
  }
  const repo = getRepository();
  // Confirm the segment actually belongs to this brand - a hidden form
  // field could otherwise be tampered with to probe another brand's
  // segment ids (same isolation discipline as everywhere else in the app).
  let icpSegmentId: string | null = null;
  if (d.icpSegmentId) {
    const seg = await repo.getIcpSegment(ctx.brand.id, d.icpSegmentId);
    if (!seg) return { error: "Target segment not found.", jobId: null };
    icpSegmentId = seg.id;
  }
  const filters: DiscoveryFilters = {
    provider: d.provider, geography: d.geography, niche: d.niche,
    buyerType: d.buyerType, csvContent: d.csvContent, csvFileName: d.csvFileName,
    icpSegmentId,
  };
  const job = await repo.createJob(ctx.brand.id, filters, d.requestedCount, ctx.user.id, getEnv().JOB_MAX_ATTEMPTS);
  revalidatePath("/discovery");
  return { error: null, jobId: job.id };
}

/** Run the next queued job synchronously (same code path as the worker). */
export async function runNextJobAction() {
  await requireActionContext();
  const id = await processOneJob(`web-${Date.now()}`);
  revalidatePath("/discovery");
  revalidatePath("/companies");
  revalidatePath("/dashboard");
  revalidatePath("/review");
  return { jobId: id };
}

export async function retryJobAction(formData: FormData) {
  const ctx = await requireActionContext();
  const jobId = String(formData.get("jobId") ?? "");
  const repo = getRepository();
  const job = await repo.getJob(jobId);
  if (!job || job.brandId !== ctx.brand.id) throw new Error("Job not found");
  if (job.status !== "failed") return;
  await repo.rescheduleJob(job.id, new Date().toISOString(), null);
  await repo.insertAuditEvent({ actorId: ctx.user.id, brandId: ctx.brand.id, entity: "discovery_job", entityId: job.id, action: "manual_retry", metadata: {} });
  revalidatePath("/discovery");
}

// ── review / company management ───────────────────────────────
export async function setCompanyStatusAction(formData: FormData) {
  const ctx = await requireActionContext();
  const status = String(formData.get("status")) as CompanyStatus;
  if (!["new", "needs_review", "approved", "rejected"].includes(status)) throw new Error("Invalid status");
  const ids = formData.getAll("companyIds").map(String).filter(Boolean);
  if (ids.length === 0) return { updated: 0 };
  const repo = getRepository();
  const updated = await repo.setBrandCompanyStatus(ctx.brand.id, ids, status, ctx.user.id);
  revalidatePath("/companies");
  revalidatePath("/review");
  revalidatePath("/dashboard");
  return { updated };
}

export async function saveCompanyNotesAction(formData: FormData) {
  const ctx = await requireActionContext();
  const companyId = String(formData.get("companyId") ?? "");
  const notes = String(formData.get("notes") ?? "").slice(0, 4000);
  const repo = getRepository();
  await repo.setBrandCompanyNotes(ctx.brand.id, companyId, notes, ctx.user.id);
  revalidatePath(`/companies/${companyId}`);
}

const companyPatchSchema = z.object({
  displayName: z.string().min(1).max(200).optional(),
  website: z.string().max(500).nullable().optional(),
  countryCode: z.string().length(2).nullable().optional(),
  industry: z.string().max(200).nullable().optional(),
  description: z.string().max(2000).nullable().optional(),
  buyerType: z.string().max(200).nullable().optional(),
  buyingSignal: z.string().max(500).nullable().optional(),
});

export async function updateCompanyAction(_prev: { error: string | null }, formData: FormData) {
  const ctx = await requireActionContext();
  const companyId = String(formData.get("companyId") ?? "");
  const raw: Record<string, unknown> = {};
  for (const key of ["displayName", "website", "countryCode", "industry", "description", "buyerType", "buyingSignal"]) {
    if (formData.has(key)) {
      const v = String(formData.get(key) ?? "").trim();
      raw[key] = v === "" ? null : v;
    }
  }
  if (raw.countryCode) raw.countryCode = String(raw.countryCode).toUpperCase();
  const parsed = companyPatchSchema.safeParse(raw);
  if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? "Invalid input" };
  if (parsed.data.countryCode && !isValidCountryCode(parsed.data.countryCode)) {
    return { error: "Country must be a valid ISO alpha-2 code." };
  }
  const repo = getRepository();
  const patch = { ...parsed.data } as Record<string, unknown>;
  if (patch.website) {
    const { normalizeDomain, normalizeWebsite } = await import("@/server/normalize/domain");
    patch.normalizedDomain = normalizeDomain(String(patch.website));
    patch.website = normalizeWebsite(String(patch.website));
  }
  if (patch.displayName) {
    const { normalizeCompanyName } = await import("@/server/normalize/name");
    patch.canonicalName = normalizeCompanyName(String(patch.displayName));
  }
  await repo.updateCompany(ctx.brand.id, companyId, patch as never, ctx.user.id);
  revalidatePath(`/companies/${companyId}`);
  revalidatePath("/companies");
  return { error: null };
}

/** Human approval gate for Autonomous Quality Control findings (Phase 8).
 *  "accepted" on a company validation with proposed corrections actually
 *  applies them (through the same updateCompany path as a manual edit,
 *  so it gets the same audit trail); "rejected" just closes the
 *  recommendation out with no changes. Nothing here runs without this
 *  call — the validator itself never writes to companies/contacts. */
export async function reviewQualityValidationAction(
  validationId: string,
  decision: "accepted" | "rejected",
): Promise<{ error: string | null }> {
  const ctx = await requireActionContext();
  const repo = getRepository();
  if (decision === "accepted") {
    const rows = await repo.listQualityValidations(ctx.brand.id, { limit: 1000 });
    const validation = rows.find((r) => r.id === validationId);
    if (validation?.entityType === "company" && validation.proposedCorrections.length > 0) {
      const patch: Record<string, unknown> = {};
      for (const c of validation.proposedCorrections) {
        if (c.field === "displayName" || c.field === "countryCode") patch[c.field] = c.proposedValue;
      }
      if (Object.keys(patch).length > 0) {
        if (patch.displayName) {
          const { normalizeCompanyName } = await import("@/server/normalize/name");
          patch.canonicalName = normalizeCompanyName(String(patch.displayName));
        }
        await repo.updateCompany(ctx.brand.id, validation.entityId, patch as never, ctx.user.id);
        revalidatePath(`/companies/${validation.entityId}`);
      }
    }
  }
  await repo.reviewQualityValidation(ctx.brand.id, validationId, decision, ctx.user.id);
  revalidatePath("/review");
  return { error: null };
}

// ── scoring configuration (PRD §7.2 — weights configurable per brand) ──
const weightsSchema = z.object({
  industry: z.coerce.number().int().min(0).max(100),
  buyerRole: z.coerce.number().int().min(0).max(100),
  sourcing: z.coerce.number().int().min(0).max(100),
  signal: z.coerce.number().int().min(0).max(100),
  geography: z.coerce.number().int().min(0).max(100),
});

export async function updateBrandWeightsAction(
  _prev: { error: string | null; saved: boolean },
  formData: FormData,
) {
  const ctx = await requireActionContext();
  if (ctx.brand.role !== "admin") {
    return { error: "Only brand admins can change scoring weights.", saved: false };
  }
  const parsed = weightsSchema.safeParse({
    industry: formData.get("industry"),
    buyerRole: formData.get("buyerRole"),
    sourcing: formData.get("sourcing"),
    signal: formData.get("signal"),
    geography: formData.get("geography"),
  });
  if (!parsed.success) return { error: "Weights must be whole numbers between 0 and 100.", saved: false };
  const sum = Object.values(parsed.data).reduce((a, b) => a + b, 0);
  if (sum !== 100) return { error: `Weights must sum to 100 (currently ${sum}).`, saved: false };
  const repo = getRepository();
  await repo.updateBrandConfigs(ctx.brand.id, ctx.brand.targetConfig, { weights: parsed.data });
  await repo.insertAuditEvent({
    actorId: ctx.user.id, brandId: ctx.brand.id, entity: "brand", entityId: ctx.brand.id,
    action: "update_scoring_weights", metadata: { weights: parsed.data },
  });
  revalidatePath("/settings");
  return { error: null, saved: true };
}

/** Recompute all fit scores for the active brand with its current weights. */
export async function rescoreBrandAction() {
  const ctx = await requireActionContext();
  if (ctx.brand.role !== "admin") return { error: "Only brand admins can rescore.", rescored: 0 };
  const repo = getRepository();
  const brand = (await repo.getBrand(ctx.brand.id)) ?? ctx.brand; // fresh config from DB
  const { rescoreBrand } = await import("@/server/scoring/rescore");
  const result = await rescoreBrand(repo, brand);
  revalidatePath("/companies");
  revalidatePath("/dashboard");
  revalidatePath("/review");
  revalidatePath("/settings");
  return { error: null, ...result };
}

export interface AiTestState {
  error: string | null;
  result: string | null;
}

/** Manual "does this actually work" check — one tiny real call, no formData. */
export async function testAiProviderAction(_prev: AiTestState): Promise<AiTestState> {
  const ctx = await requireActionContext();
  if (ctx.brand.role !== "admin") return { error: "Only brand admins can test the AI provider.", result: null };
  const ai = getAiProvider();
  if (ai.name === "none" || !ai.isConfigured()) {
    return { error: ai.setupHint() ?? "No AI provider is configured.", result: null };
  }
  const started = Date.now();
  try {
    const reply = await ai.complete({ system: "Reply with exactly one word.", user: "Say: OK" });
    const ms = Date.now() - started;
    if (!reply) return { error: `${ai.name} returned no response.`, result: null };
    return { error: null, result: `${ai.name} replied "${reply.trim().slice(0, 40)}" in ${ms}ms.` };
  } catch (err) {
    return { error: err instanceof Error ? err.message : "Unknown error contacting the AI provider.", result: null };
  }
}

// ── Phase C: commercial intelligence ─────────────────────────
// Role model: segments are admin-only; research data (profiles, signals,
// contacts) is editable by admin + researcher; sales is read-only.

type Ctx = Awaited<ReturnType<typeof requireActionContext>>;

function requireEditor(ctx: Ctx): { error: string } | null {
  if (ctx.brand.role === "sales") return { error: "Your role is read-only for research data." };
  return null;
}

function requireCommercialEditor(ctx: Ctx): { error: string } | null {
  if (ctx.brand.role === "sales") {
    return { error: "Your role is read-only for commercial pipeline actions." };
  }
  return null;
}

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const MANUAL_OPPORTUNITY_DEMAND = ["potential", "inferred", "publicly_announced"] as const;
const OPPORTUNITY_VALUE_BASES = ["rfq", "quotation", "published_price", "manual_estimate"] as const;

function pipelineErrorText(err: unknown, fallback: string): string {
  return err instanceof Error && err.message ? err.message : fallback;
}

const csvList = (s: string) => s.split(/[,\n]/).map((x) => x.trim()).filter(Boolean);

function friendlyDuplicateError(err: unknown): string | null {
  const msg = err instanceof Error ? err.message : String(err);
  if (/unique|duplicate/i.test(msg)) return "A record with this identity already exists (deduplication).";
  return null;
}

const segmentSchema = z.object({
  name: z.string().min(1).max(120),
  description: z.string().max(1000).default(""),
  countries: z.string().max(500).default(""),
  industries: z.string().max(1000).default(""),
  subIndustries: z.string().max(1000).default(""),
  companyTypes: z.string().max(1000).default(""),
  companySizes: z.string().max(500).default(""),
  buyerProfiles: z.string().max(1000).default(""),
  productCategories: z.string().max(1000).default(""),
  exclusionCriteria: z.string().max(1000).default(""),
});

export async function createIcpSegmentAction(_prev: { error: string | null }, formData: FormData) {
  // An explicit brandId (e.g. "create this AI-recommended segment" button on
  // a DIFFERENT business's onboarding page) must be re-checked for admin-on-
  // THAT-business via requireBusinessAdmin - accepting a client-supplied
  // brandId without this would let an admin of one business write ICP
  // segments into any other business just by posting its id. Without an
  // explicit brandId, behavior is unchanged from before: act on the
  // viewer's own active brand.
  const explicitBrandId = String(formData.get("brandId") ?? "").trim();
  const ctx = explicitBrandId ? await requireBusinessAdmin(explicitBrandId) : await requireActionContext();
  if (!explicitBrandId && ctx.brand.role !== "admin") {
    return { error: "Only brand admins can manage ICP segments." };
  }
  const brandId = explicitBrandId || ctx.brand.id;
  const parsed = segmentSchema.safeParse(Object.fromEntries(formData));
  if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? "Invalid input" };
  const d = parsed.data;
  const repo = getRepository();
  try {
    await repo.createIcpSegment({
      brandId, name: d.name, description: d.description || null, isActive: true,
      countries: csvList(d.countries).map((c) => c.toUpperCase()), industries: csvList(d.industries),
      subIndustries: csvList(d.subIndustries), companyTypes: csvList(d.companyTypes),
      companySizes: csvList(d.companySizes), buyerProfiles: csvList(d.buyerProfiles),
      productCategories: csvList(d.productCategories), exclusionCriteria: csvList(d.exclusionCriteria),
      scoringWeights: null, createdBy: ctx.user.id,
    });
  } catch (err) {
    return { error: friendlyDuplicateError(err) ?? "Could not create segment." };
  }
  await repo.insertAuditEvent({
    actorId: ctx.user.id, brandId, entity: "icp_segment", entityId: null,
    action: "create", metadata: { name: d.name },
  });
  revalidatePath("/segments");
  revalidatePath(`/settings/businesses/${brandId}`);
  return { error: null };
}

export async function setSegmentActiveAction(formData: FormData) {
  const ctx = await requireActionContext();
  if (ctx.brand.role !== "admin") throw new Error("Only brand admins can manage ICP segments.");
  const segmentId = String(formData.get("segmentId") ?? "");
  const active = String(formData.get("active")) === "true";
  const repo = getRepository();
  await repo.setIcpSegmentActive(ctx.brand.id, segmentId, active);
  await repo.insertAuditEvent({
    actorId: ctx.user.id, brandId: ctx.brand.id, entity: "icp_segment", entityId: segmentId,
    action: active ? "activate" : "deactivate", metadata: {},
  });
  revalidatePath("/segments");
}

const profileSchema = z.object({
  companyId: z.string().min(1),
  businessModel: z.string().max(1000).default(""),
  purchasingRelevance: z.string().max(1000).default(""),
  expansionActivity: z.string().max(1000).default(""),
  procurementActivity: z.string().max(1000).default(""),
  sourcingInfo: z.string().max(1000).default(""),
  competitorInfo: z.string().max(1000).default(""),
  confidence: z.enum(["low", "medium", "high"]).or(z.literal("")).default(""),
  evidenceUrl: z.string().max(500).default(""),
});

export async function saveAccountProfileAction(_prev: { error: string | null; saved: boolean }, formData: FormData) {
  const ctx = await requireActionContext();
  const deny = requireEditor(ctx);
  if (deny) return { ...deny, saved: false };
  const parsed = profileSchema.safeParse(Object.fromEntries(formData));
  if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? "Invalid input", saved: false };
  const d = parsed.data;
  const repo = getRepository();
  const bc = await repo.getBrandCompany(ctx.brand.id, d.companyId);
  if (!bc) return { error: "Company not found in this brand workspace.", saved: false };
  const nowIso = new Date().toISOString();
  await repo.upsertAccountProfile({
    brandId: ctx.brand.id, companyId: d.companyId,
    businessModel: d.businessModel || null, purchasingRelevance: d.purchasingRelevance || null,
    documentedProjects: (await repo.getAccountProfile(ctx.brand.id, d.companyId))?.documentedProjects ?? [],
    expansionActivity: d.expansionActivity || null, procurementActivity: d.procurementActivity || null,
    sourcingInfo: d.sourcingInfo || null, competitorInfo: d.competitorInfo || null,
    confidence: d.confidence || null, researchedAt: nowIso, dataFreshnessAt: nowIso, researchedBy: ctx.user.id,
  });
  // Optional: link the research to a source so claims stay traceable.
  if (d.evidenceUrl) {
    const src = await repo.insertSource({
      provider: "manual", sourceUrl: d.evidenceUrl, title: "Account research source",
      sourceType: "manual_entry", usageRights: null, jobId: null,
    });
    await repo.insertEvidence({
      companyId: d.companyId, sourceId: src.id, claimType: "account_research",
      claimText: "Account profile updated from this source", excerpt: null, observedAt: nowIso, confidence: null,
    });
  }
  await repo.insertAuditEvent({
    actorId: ctx.user.id, brandId: ctx.brand.id, entity: "account_profile", entityId: d.companyId,
    action: "upsert", metadata: { evidenceUrl: d.evidenceUrl || null },
  });
  revalidatePath(`/companies/${d.companyId}`);
  return { error: null, saved: true };
}

const signalSchema = z.object({
  companyId: z.string().min(1),
  category: z.string().min(1),
  description: z.string().min(1).max(2000),
  sourceUrl: z.string().url().max(500),
  publishedAt: z.string().default(""),
  confidence: z.enum(["low", "medium", "high"]).or(z.literal("")).default(""),
  commercialRelevance: z.string().max(1000).default(""),
  recommendedAction: z.string().max(1000).default(""),
  expiresAt: z.string().default(""),
});

export async function createSignalAction(_prev: { error: string | null; created: boolean }, formData: FormData) {
  const ctx = await requireActionContext();
  const deny = requireEditor(ctx);
  if (deny) return { ...deny, created: false };
  const parsed = signalSchema.safeParse(Object.fromEntries(formData));
  if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? "Invalid input", created: false };
  const d = parsed.data;
  const { SIGNAL_CATEGORIES } = await import("@/server/db/types");
  if (!(SIGNAL_CATEGORIES as readonly string[]).includes(d.category)) {
    return { error: "Unknown signal category.", created: false };
  }
  const repo = getRepository();
  const bc = await repo.getBrandCompany(ctx.brand.id, d.companyId);
  if (!bc) return { error: "Company not found in this brand workspace.", created: false };
  const src = await repo.insertSource({
    provider: "manual", sourceUrl: d.sourceUrl, title: d.description.slice(0, 160),
    sourceType: "manual_entry", usageRights: null, jobId: null,
  });
  const { signal, created } = await repo.createSignal({
    brandId: ctx.brand.id, companyId: d.companyId, icpSegmentId: null,
    category: d.category as never, description: d.description, sourceId: src.id,
    publishedAt: d.publishedAt ? new Date(d.publishedAt).toISOString() : null,
    confidence: d.confidence || null, commercialRelevance: d.commercialRelevance || null,
    recommendedAction: d.recommendedAction || null,
    expiresAt: d.expiresAt ? new Date(d.expiresAt).toISOString() : null,
  });
  await repo.insertAuditEvent({
    actorId: ctx.user.id, brandId: ctx.brand.id, entity: "signal", entityId: signal.id,
    action: created ? "create" : "create_duplicate_ignored", metadata: { category: d.category },
  });
  revalidatePath("/signals");
  revalidatePath(`/companies/${d.companyId}`);
  return { error: created ? null : "An identical signal (same company, source, category) already exists.", created };
}

export async function setSignalStatusAction(formData: FormData) {
  const ctx = await requireActionContext();
  const deny = requireEditor(ctx);
  if (deny) throw new Error(deny.error);
  const signalId = String(formData.get("signalId") ?? "");
  const status = String(formData.get("status") ?? "");
  if (!["active", "expired", "dismissed"].includes(status)) throw new Error("Invalid status");
  const repo = getRepository();
  await repo.updateSignalStatus(ctx.brand.id, signalId, status as never);
  await repo.insertAuditEvent({
    actorId: ctx.user.id, brandId: ctx.brand.id, entity: "signal", entityId: signalId,
    action: `status:${status}`, metadata: {},
  });
  revalidatePath("/signals");
}

const contactSchema = z.object({
  companyId: z.string().min(1),
  fullName: z.string().min(1).max(200),
  role: z.string().max(200).default(""),
  department: z.string().max(200).default(""),
  profileUrl: z.string().max(500).default(""),
  email: z.string().max(300).default(""),
  sourceUrl: z.string().url().max(500),
  influence: z.string().max(200).default(""),
  confidence: z.enum(["low", "medium", "high"]).or(z.literal("")).default(""),
});

export async function createContactAction(_prev: { error: string | null }, formData: FormData) {
  const ctx = await requireActionContext();
  const deny = requireEditor(ctx);
  if (deny) return deny;
  const parsed = contactSchema.safeParse(Object.fromEntries(formData));
  if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? "Invalid input" };
  const d = parsed.data;
  const repo = getRepository();
  const bc = await repo.getBrandCompany(ctx.brand.id, d.companyId);
  if (!bc) return { error: "Company not found in this brand workspace." };
  const src = await repo.insertSource({
    provider: "manual", sourceUrl: d.sourceUrl, title: `Contact source: ${d.fullName}`,
    sourceType: "manual_entry", usageRights: null, jobId: null,
  });
  try {
    await repo.createContact({
      brandId: ctx.brand.id, companyId: d.companyId, fullName: d.fullName,
      role: d.role || null, department: d.department || null, profileUrl: d.profileUrl || null,
      email: d.email || null, emailStatus: d.email ? "found" : "unknown",
      emailSourceId: d.email ? src.id : null, verificationProvider: null, verifiedAt: null,
      influence: d.influence || null, confidence: d.confidence || null,
      sourceId: src.id, reviewStatus: "pending", // never auto-approved
    });
  } catch (err) {
    return { error: friendlyDuplicateError(err) ?? "Could not create contact." };
  }
  await repo.insertAuditEvent({
    actorId: ctx.user.id, brandId: ctx.brand.id, entity: "contact", entityId: null,
    action: "create", metadata: { fullName: d.fullName, companyId: d.companyId },
  });
  revalidatePath("/contacts");
  revalidatePath(`/companies/${d.companyId}`);
  return { error: null };
}

export async function importContactsCsvAction(
  _prev: { result: ContactImportResult | null; error: string | null },
  formData: FormData,
): Promise<{ result: ContactImportResult | null; error: string | null }> {
  const ctx = await requireActionContext();
  const deny = requireEditor(ctx);
  if (deny) return { result: null, error: deny.error };
  const file = formData.get("file");
  if (!(file instanceof File) || file.size === 0) return { result: null, error: "No file selected." };
  const fileName = file.name.slice(0, 200);
  const isXlsx = /\.xlsx?$/i.test(fileName);
  const repo = getRepository();
  const result = isXlsx
    ? await importContactsFromXlsx(repo, ctx.brand.id, Buffer.from(await file.arrayBuffer()), fileName)
    : await importContactsFromCsv(repo, ctx.brand.id, await file.text(), fileName);
  await repo.insertAuditEvent({
    actorId: ctx.user.id, brandId: ctx.brand.id, entity: "contact", entityId: null,
    action: isXlsx ? "xlsx_import" : "csv_import",
    metadata: { fileName, total: result.total, created: result.created, duplicateSkipped: result.duplicateSkipped, errors: result.errors },
  });
  revalidatePath("/contacts");
  revalidatePath("/companies");
  return { result, error: null };
}

export async function setContactReviewAction(formData: FormData) {
  const ctx = await requireActionContext();
  const deny = requireEditor(ctx);
  if (deny) throw new Error(deny.error);
  const status = String(formData.get("status") ?? "");
  if (!["approved", "rejected", "pending"].includes(status)) throw new Error("Invalid review status");
  const ids = formData.getAll("contactIds").map(String).filter(Boolean);
  if (ids.length === 0) return;
  const repo = getRepository();
  await repo.setContactReviewStatus(ctx.brand.id, ids, status as never, ctx.user.id);
  revalidatePath("/contacts");
}

// ── provider engine (Phase D, PERMA) ─────────────────────────
// Settings are platform-level: governed by users who are admin in ANY brand.

function requirePlatformAdmin(ctx: Ctx): { error: string } | null {
  if (!ctx.brands.some((b) => b.role === "admin")) {
    return { error: "Only a brand admin can manage provider and budget settings." };
  }
  return null;
}

export async function updateProviderSettingsAction(_prev: { error: string | null; saved: boolean }, formData: FormData) {
  const ctx = await requireActionContext();
  const deny = requirePlatformAdmin(ctx);
  if (deny) return { ...deny, saved: false };
  const provider = String(formData.get("provider") ?? "");
  if (!provider) return { error: "Missing provider.", saved: false };
  const num = (k: string): number | null | undefined => {
    const v = formData.get(k);
    if (v == null) return undefined;
    const s = String(v).trim();
    if (s === "") return null;
    const n = Number(s);
    return Number.isFinite(n) && n >= 0 ? n : undefined;
  };
  const repo = getRepository();
  const updated = await repo.updateProviderSettings(provider, {
    enabled: String(formData.get("enabled")) === "on",
    ...(num("dailyCallLimit") !== undefined ? { dailyCallLimit: num("dailyCallLimit")! } : {}),
    ...(num("monthlyLimitCents") !== undefined ? { monthlyLimitCents: num("monthlyLimitCents")! } : {}),
    ...(num("priority") !== undefined ? { priority: num("priority")! } : {}),
  });
  if (!updated) return { error: "Unknown provider.", saved: false };
  await repo.insertAuditEvent({
    actorId: ctx.user.id, brandId: ctx.brand.id, entity: "provider_settings", entityId: provider,
    action: "update", metadata: { enabled: updated.enabled },
  });
  revalidatePath("/settings/providers");
  return { error: null, saved: true };
}

export async function updateBudgetSettingsAction(_prev: { error: string | null; saved: boolean }, formData: FormData) {
  const ctx = await requireActionContext();
  const deny = requirePlatformAdmin(ctx);
  if (deny) return { ...deny, saved: false };
  const dollars = Number(String(formData.get("monthlyBudgetDollars") ?? "0"));
  const dailyRaw = String(formData.get("dailyCallLimit") ?? "").trim();
  const daily = dailyRaw === "" ? null : Math.max(0, Math.floor(Number(dailyRaw)));
  if (!Number.isFinite(dollars) || dollars < 0) return { error: "Invalid budget.", saved: false };
  if (dailyRaw !== "" && !Number.isFinite(daily)) return { error: "Invalid daily limit.", saved: false };
  const repo = getRepository();
  await repo.updateBudgetSettings({
    freeOnly: String(formData.get("freeOnly")) === "on",
    monthlyBudgetCents: Math.round(dollars * 100),
    dailyCallLimit: daily,
  }, ctx.user.id);
  await repo.insertAuditEvent({
    actorId: ctx.user.id, brandId: ctx.brand.id, entity: "budget_settings", entityId: null,
    action: "update",
    metadata: { freeOnly: String(formData.get("freeOnly")) === "on", monthlyBudgetDollars: dollars, dailyCallLimit: daily },
  });
  revalidatePath("/settings/providers");
  return { error: null, saved: true };
}

export interface EnrichmentActionState {
  error: string | null;
  summary: string | null;
}

export async function runContactEnrichmentAction(_prev: EnrichmentActionState, formData: FormData): Promise<EnrichmentActionState> {
  const ctx = await requireActionContext();
  const deny = requireEditor(ctx);
  if (deny) return { error: deny.error, summary: null };
  const companyLimit = Math.min(Math.max(1, Number(formData.get("companyLimit") ?? 5) || 5), 20);
  const repo = getRepository();
  const { runContactEnrichment } = await import("@/server/contacts/router");
  const summary = await runContactEnrichment(repo, ctx.brand, { companyLimit });
  revalidatePath("/contacts");
  revalidatePath("/settings/providers");
  return {
    error: null,
    summary: `${summary.companiesProcessed} companies processed · ${summary.contactsCreated} contacts queued for approval · ${summary.patternEmailsGenerated} pattern candidates · ${summary.duplicates} duplicates · ${summary.errors} provider errors`,
  };
}

export async function runTenderDiscoveryAction(_prev: EnrichmentActionState, formData: FormData): Promise<EnrichmentActionState> {
  const ctx = await requireActionContext();
  const deny = requireEditor(ctx);
  if (deny) return { error: deny.error, summary: null };
  const maxRecords = Math.min(Math.max(10, Number(formData.get("maxRecords") ?? 100) || 100), 500);
  const repo = getRepository();
  const { runTenderDiscovery } = await import("@/server/tenders/router");
  const summary = await runTenderDiscovery(repo, ctx.brand, { maxRecordsPerProvider: maxRecords });
  revalidatePath("/procurement");
  revalidatePath("/signals");
  return {
    error: null,
    summary: `${summary.tendersFetched} tenders fetched · ${summary.tendersCreated} new · ${summary.tendersUpdated} refreshed · ${summary.relevant} relevant · ${summary.companiesCreated} new issuers · ${summary.signalsCreated} signals · ${summary.errors} errors`,
  };
}

export async function runGdeltMonitorAction(_prev: EnrichmentActionState, formData: FormData): Promise<EnrichmentActionState> {
  const ctx = await requireActionContext();
  const deny = requireEditor(ctx);
  if (deny) return { error: deny.error, summary: null };
  const companyLimit = Math.min(Math.max(1, Number(formData.get("companyLimit") ?? 10) || 10), 50);
  const repo = getRepository();
  const { runGdeltMonitor } = await import("@/server/signals/gdelt");
  const summary = await runGdeltMonitor(repo, ctx.brand, { companyLimit });
  revalidatePath("/procurement");
  revalidatePath("/signals");
  return {
    error: null,
    summary: `${summary.companiesMonitored} companies monitored · ${summary.articlesSeen} articles · ${summary.signalsCreated} new signals · ${summary.duplicatesSkipped} duplicates · ${summary.errors} errors`,
  };
}

export async function setTenderRelevanceStatusAction(formData: FormData) {
  const ctx = await requireActionContext();
  const deny = requireEditor(ctx);
  if (deny) throw new Error(deny.error);
  const relevanceId = String(formData.get("relevanceId") ?? "");
  const status = String(formData.get("status") ?? "");
  if (!relevanceId || !["reviewed", "dismissed", "accepted", "new"].includes(status)) {
    throw new Error("Invalid relevance status update");
  }
  const repo = getRepository();
  await repo.setTenderRelevanceStatus(ctx.brand.id, relevanceId, status as "reviewed" | "dismissed" | "accepted" | "new");
  await repo.insertAuditEvent({
    actorId: ctx.user.id, brandId: ctx.brand.id, entity: "tender_brand_relevance", entityId: relevanceId,
    action: `review:${status}`, metadata: {},
  });
  revalidatePath("/procurement");
}

export async function verifyContactEmailAction(formData: FormData) {
  const ctx = await requireActionContext();
  const deny = requireEditor(ctx);
  if (deny) throw new Error(deny.error);
  const contactId = String(formData.get("contactId") ?? "");
  if (!contactId) throw new Error("Missing contact");
  const repo = getRepository();
  const budget = await repo.getBudgetSettings();
  const settings = await repo.listProviderSettings();

  // Prefer Hunter's real SMTP-backed check when an admin has actually
  // configured and approved it - it can return a genuine "verified"
  // status, which the free check never can (no live SMTP probe). Fall
  // back to the free check (no key, no budget, no setup) otherwise - it
  // only ever confirms real problems (invalid) or passes with an honest
  // "accept_all" (mailbox existence unconfirmed), never overclaiming.
  const hunterSettings = settings.find((s) => s.provider === "hunter_verify");
  const { HunterProvider } = await import("@/server/contacts/providers/hunter");
  const hunter = new HunterProvider();
  const useHunter = !!hunterSettings?.enabled && hunter.isConfigured() && !budget.freeOnly;

  const providerName = useHunter ? "hunter_verify" : "free_verify";
  const verifySettings = useHunter ? hunterSettings! : settings.find((s) => s.provider === "free_verify");
  let verifier: { verifyEmail?: (email: string) => Promise<import("@/server/db/types").EmailVerificationResult> };
  if (useHunter) {
    verifier = hunter;
  } else {
    if (!verifySettings?.enabled) {
      throw new Error("Email verification is not available: free_verify is disabled in Provider settings.");
    }
    const { FreeVerifyProvider } = await import("@/server/contacts/providers/free-verify");
    verifier = new FreeVerifyProvider();
  }
  if (!verifier.verifyEmail) throw new Error("Verification is not available for the selected provider.");

  const contact = (await repo.listContacts(ctx.brand.id, { limit: 1000 })).items.find((c) => c.id === contactId);
  if (!contact?.email) throw new Error("Contact has no email to verify.");
  const started = Date.now();
  try {
    const result = await verifier.verifyEmail(contact.email);
    await repo.recordProviderAttempt({
      brandId: ctx.brand.id, companyId: contact.companyId, provider: providerName,
      operation: "email_verification", status: "success", error: null,
      calls: 1, costCents: verifySettings?.costPerCallCents ?? 0, results: 1,
      durationMs: Date.now() - started, detail: { status: result.status },
    });
    await repo.applyEmailVerification(ctx.brand.id, contactId, result);
  } catch (err) {
    await repo.recordProviderAttempt({
      brandId: ctx.brand.id, companyId: contact.companyId, provider: providerName,
      operation: "email_verification", status: "failed",
      error: err instanceof Error ? err.message.slice(0, 300) : "verify error",
      calls: 1, costCents: 0, results: 0, durationMs: Date.now() - started, detail: {},
    });
    throw err;
  }
  revalidatePath("/contacts");
}


// ── Stage 3e: pipeline + matching actions ────────────────────────────────

const OPPORTUNITY_STAGES = [
  "discovered", "researching", "qualified", "contact_identified", "contact_approved",
  "outreach_ready", "rfq_received", "sourcing", "supplier_matched",
  "quotation_submitted", "negotiation", "purchase_order", "lost",
];

export async function transitionOpportunityStageAction(formData: FormData) {
  const ctx = await requireActionContext();
  const deny = requireEditor(ctx);
  if (deny) throw new Error(deny.error);
  const opportunityId = String(formData.get("opportunityId") ?? "");
  const stage = String(formData.get("stage") ?? "");
  if (!OPPORTUNITY_STAGES.includes(stage)) throw new Error("Invalid stage");
  const repo = getRepository();
  const { transitionStage } = await import("@/server/pipeline/opportunities");
  await transitionStage(repo, ctx.brand.id, opportunityId, stage as never, ctx.user.id);
  await repo.insertAuditEvent({
    actorId: ctx.user.id, brandId: ctx.brand.id, entity: "commercial_opportunity",
    entityId: opportunityId, action: `stage:${stage}`, metadata: {},
  });
  revalidatePath("/pipeline");
  revalidatePath(`/pipeline/${opportunityId}`);
}

export async function closeOpportunityWonAction(formData: FormData) {
  const ctx = await requireActionContext();
  const deny = requireEditor(ctx);
  if (deny) throw new Error(deny.error);
  const opportunityId = String(formData.get("opportunityId") ?? "");
  const value = Number(formData.get("value"));
  const currency = String(formData.get("currency") ?? "").trim();
  const notesRaw = String(formData.get("notes") ?? "").trim();
  const repo = getRepository();
  const { closeOpportunityWon } = await import("@/server/pipeline/opportunities");
  const { opportunity, order } = await closeOpportunityWon(
    repo, ctx.brand.id, opportunityId, value, currency, notesRaw || null, ctx.user.id,
  );
  await repo.insertAuditEvent({
    actorId: ctx.user.id, brandId: ctx.brand.id, entity: "commercial_opportunity",
    entityId: opportunity.id, action: "stage:won",
    metadata: { value: order.value, currency: order.currency },
  });
  revalidatePath("/pipeline");
  revalidatePath(`/pipeline/${opportunity.id}`);
  revalidatePath("/analytics");
}

export async function setSupplierMatchStatusAction(formData: FormData) {
  const ctx = await requireActionContext();
  const deny = requireEditor(ctx);
  if (deny) throw new Error(deny.error);
  const matchId = String(formData.get("matchId") ?? "");
  const status = String(formData.get("status") ?? "");
  if (!["new", "reviewed", "dismissed", "accepted"].includes(status)) throw new Error("Invalid status");
  const repo = getRepository();
  await repo.setSupplierMatchStatus(ctx.brand.id, matchId, status as never);
  await repo.insertAuditEvent({
    actorId: ctx.user.id, brandId: ctx.brand.id, entity: "supplier_match",
    entityId: matchId, action: `status:${status}`, metadata: {},
  });
  revalidatePath("/matching");
}

// ── Commercial revenue loop: manual opportunities + quotation builder ──────

export async function createManualOpportunityAction(
  _prev: { error: string | null; id?: string },
  formData: FormData,
): Promise<{ error: string | null; id?: string }> {
  const ctx = await requireActionContext();
  const deny = requireCommercialEditor(ctx);
  if (deny) return { error: deny.error };
  const buyerCompanyId = String(formData.get("buyerCompanyId") ?? "").trim();
  const demandClass = String(formData.get("demandClass") ?? "potential").trim();
  const nextAction = String(formData.get("nextAction") ?? "").trim();
  if (!UUID_RE.test(buyerCompanyId)) return { error: "Choose a buyer company." };
  if (!MANUAL_OPPORTUNITY_DEMAND.includes(demandClass as (typeof MANUAL_OPPORTUNITY_DEMAND)[number])) {
    return { error: "Choose a valid demand class." };
  }
  if (nextAction.length > 500) return { error: "Next action must be 500 characters or fewer." };

  const repo = getRepository();
  if (!(await repo.getBrandCompany(ctx.brand.id, buyerCompanyId))) {
    return { error: "Buyer company is not part of this workspace." };
  }
  try {
    const { createManualOpportunity } = await import("@/server/pipeline/opportunities");
    const opportunity = await createManualOpportunity(repo, ctx.brand, {
      buyerCompanyId,
      origin: "manual",
      demandClass: demandClass as (typeof MANUAL_OPPORTUNITY_DEMAND)[number],
      nextAction: nextAction || null,
      actorId: ctx.user.id,
    });
    await repo.insertAuditEvent({
      actorId: ctx.user.id,
      brandId: ctx.brand.id,
      entity: "commercial_opportunity",
      entityId: opportunity.id,
      action: "created",
      metadata: { origin: opportunity.origin, buyerCompanyId },
    });
    revalidatePath("/pipeline");
    revalidatePath(`/pipeline/${opportunity.id}`);
    return { error: null, id: opportunity.id };
  } catch (err) {
    return { error: pipelineErrorText(err, "Could not create opportunity.") };
  }
}

export async function updateOpportunityDetailsAction(
  _prev: { error: string | null; ok?: boolean },
  formData: FormData,
): Promise<{ error: string | null; ok?: boolean }> {
  const ctx = await requireActionContext();
  const deny = requireCommercialEditor(ctx);
  if (deny) return { error: deny.error, ok: false };
  const opportunityId = String(formData.get("opportunityId") ?? "").trim();
  if (!UUID_RE.test(opportunityId)) return { error: "Opportunity not found.", ok: false };

  const repo = getRepository();
  const opportunity = await repo.getOpportunity(ctx.brand.id, opportunityId);
  if (!opportunity) return { error: "Opportunity not found.", ok: false };

  const nextRaw = String(formData.get("nextAction") ?? "").trim();
  if (nextRaw.length > 500) {
    return { error: "Next action must be 500 characters or fewer.", ok: false };
  }

  const valueRaw = String(formData.get("estimatedValue") ?? "").trim();
  let estimatedValue: number | null = null;
  if (valueRaw) {
    const parsed = Number(valueRaw);
    if (!Number.isFinite(parsed) || parsed <= 0) {
      return { error: "Estimated value must be a positive number.", ok: false };
    }
    estimatedValue = Math.round((parsed + Number.EPSILON) * 100) / 100;
  }

  let valueBasis: ValueBasis | null = null;
  let currency: string | null = null;
  if (estimatedValue !== null) {
    const basisRaw = String(formData.get("valueBasis") ?? "").trim();
    if (!OPPORTUNITY_VALUE_BASES.includes(basisRaw as (typeof OPPORTUNITY_VALUE_BASES)[number])) {
      return { error: "Choose a value basis when entering an estimated value.", ok: false };
    }
    valueBasis = basisRaw as ValueBasis;
    currency = String(formData.get("currency") ?? "").trim().toUpperCase();
    if (!/^[A-Z]{3}$/.test(currency)) {
      return { error: "Currency must be a 3-letter code such as USD.", ok: false };
    }
  }

  const contactRaw = String(formData.get("primaryContactId") ?? "").trim();
  let primaryContactId: string | null = null;
  if (contactRaw) {
    if (!UUID_RE.test(contactRaw)) return { error: "Choose a valid primary contact.", ok: false };
    const buyerContacts = await repo.listContacts(ctx.brand.id, {
      companyId: opportunity.buyerCompanyId,
      limit: 1000,
    });
    if (!buyerContacts.items.some((c) => c.id === contactRaw)) {
      return { error: "Primary contact must belong to the buyer company.", ok: false };
    }
    primaryContactId = contactRaw;
  }

  try {
    const { setEstimatedValue, setNextAction, setPrimaryContact } = await import(
      "@/server/pipeline/opportunities"
    );
    if (
      opportunity.estimatedValue !== estimatedValue ||
      opportunity.valueBasis !== valueBasis ||
      opportunity.currency !== currency
    ) {
      await setEstimatedValue(
        repo, ctx.brand.id, opportunityId, estimatedValue, valueBasis, currency, ctx.user.id,
      );
    }
    await setPrimaryContact(repo, ctx.brand.id, opportunityId, primaryContactId, ctx.user.id);
    await setNextAction(repo, ctx.brand.id, opportunityId, nextRaw || null, ctx.user.id);
    await repo.insertAuditEvent({
      actorId: ctx.user.id,
      brandId: ctx.brand.id,
      entity: "commercial_opportunity",
      entityId: opportunityId,
      action: "details_updated",
      metadata: { estimatedValue, valueBasis, currency, primaryContactId, nextAction: nextRaw || null },
    });
    revalidatePath("/pipeline");
    revalidatePath(`/pipeline/${opportunityId}`);
    return { error: null, ok: true };
  } catch (err) {
    return { error: pipelineErrorText(err, "Could not update opportunity."), ok: false };
  }
}

export async function saveQuotationAction(
  _prev: { error: string | null; quoteId?: string },
  formData: FormData,
): Promise<{ error: string | null; quoteId?: string }> {
  const ctx = await requireActionContext();
  const deny = requireCommercialEditor(ctx);
  if (deny) return { error: deny.error };
  const opportunityId = String(formData.get("opportunityId") ?? "").trim();
  const quotationId = String(formData.get("quotationId") ?? "").trim();
  if (!UUID_RE.test(opportunityId)) return { error: "Opportunity not found." };
  if (quotationId && !UUID_RE.test(quotationId)) return { error: "Quotation not found." };

  try {
    const service = await import("@/server/pipeline/quotations");
    const items = service.parseQuotationItemsJson(String(formData.get("itemsJson") ?? ""));
    const meta = service.normalizeQuotationMeta({
      currency: formData.get("currency"),
      notes: formData.get("notes"),
      rfqId: formData.get("rfqId"),
    });
    const repo = getRepository();
    const input = { items, ...meta };
    const quote = quotationId
      ? await service.updateQuotationDraft(
          repo, ctx.brand.id, opportunityId, quotationId, input, ctx.user.id,
        )
      : await service.createQuotationDraft(
          repo, ctx.brand.id, opportunityId, input, ctx.user.id,
        );
    await repo.insertAuditEvent({
      actorId: ctx.user.id,
      brandId: ctx.brand.id,
      entity: "quotation",
      entityId: quote.id,
      action: quotationId ? "updated" : "created",
      metadata: {
        opportunityId,
        totalAmount: quote.totalAmount,
        currency: quote.currency,
        lineItems: items.length,
      },
    });
    revalidatePath("/pipeline");
    revalidatePath(`/pipeline/${opportunityId}`);
    return { error: null, quoteId: quote.id };
  } catch (err) {
    return { error: pipelineErrorText(err, "Could not save quotation.") };
  }
}

export async function setQuotationStatusAction(
  opportunityId: string,
  quotationId: string,
  nextStatus: string,
): Promise<{ error: string | null }> {
  const ctx = await requireActionContext();
  const deny = requireCommercialEditor(ctx);
  if (deny) return { error: deny.error };
  if (!UUID_RE.test(opportunityId) || !UUID_RE.test(quotationId)) {
    return { error: "Quotation not found." };
  }
  try {
    const repo = getRepository();
    const { transitionQuotationStatus } = await import("@/server/pipeline/quotations");
    const quote = await transitionQuotationStatus(
      repo, ctx.brand.id, opportunityId, quotationId, nextStatus, ctx.user.id,
    );
    await repo.insertAuditEvent({
      actorId: ctx.user.id,
      brandId: ctx.brand.id,
      entity: "quotation",
      entityId: quotationId,
      action: `status:${nextStatus}`,
      metadata: { opportunityId, totalAmount: quote.totalAmount, currency: quote.currency },
    });
    revalidatePath("/pipeline");
    revalidatePath(`/pipeline/${opportunityId}`);
    return { error: null };
  } catch (err) {
    return { error: pipelineErrorText(err, "Could not update quotation status.") };
  }
}

// ── Manual RFQ capture and status workflow ────────────────────────────────

export async function createRfqAction(
  _prev: { error: string | null; id?: string },
  formData: FormData,
): Promise<{ error: string | null; id?: string }> {
  const ctx = await requireActionContext();
  const deny = requireCommercialEditor(ctx);
  if (deny) return { error: deny.error };
  const opportunityId = String(formData.get("opportunityId") ?? "").trim();
  if (!UUID_RE.test(opportunityId)) return { error: "Opportunity not found." };
  const field = (name: string): string => {
    const value = formData.get(name);
    return typeof value === "string" ? value : "";
  };
  try {
    const repo = getRepository();
    const { createManualRfq } = await import("@/server/pipeline/rfqs");
    const rfq = await createManualRfq(
      repo,
      ctx.brand.id,
      opportunityId,
      {
        reference: field("reference"),
        specifications: field("specifications"),
        quantities: field("quantities"),
        targetPrice: field("targetPrice"),
        currency: field("currency"),
        responseDeadline: field("responseDeadline"),
      },
      ctx.user.id,
    );
    await repo.insertAuditEvent({
      actorId: ctx.user.id,
      brandId: ctx.brand.id,
      entity: "rfq",
      entityId: rfq.id,
      action: "created",
      metadata: {
        opportunityId,
        reference: rfq.reference,
        targetPrice: rfq.targetPrice,
        currency: rfq.currency,
        responseDeadline: rfq.responseDeadline,
      },
    });
    revalidatePath("/pipeline");
    revalidatePath(`/pipeline/${opportunityId}`);
    return { error: null, id: rfq.id };
  } catch (err) {
    return { error: pipelineErrorText(err, "Could not record the RFQ.") };
  }
}

export async function setRfqStatusAction(
  opportunityId: string,
  rfqId: string,
  nextStatus: string,
): Promise<{ error: string | null }> {
  const ctx = await requireActionContext();
  const deny = requireCommercialEditor(ctx);
  if (deny) return { error: deny.error };
  if (!UUID_RE.test(opportunityId) || !UUID_RE.test(rfqId)) {
    return { error: "RFQ not found." };
  }
  try {
    const repo = getRepository();
    const { transitionRfqStatus } = await import("@/server/pipeline/rfqs");
    const rfq = await transitionRfqStatus(
      repo,
      ctx.brand.id,
      opportunityId,
      rfqId,
      nextStatus,
      ctx.user.id,
    );
    await repo.insertAuditEvent({
      actorId: ctx.user.id,
      brandId: ctx.brand.id,
      entity: "rfq",
      entityId: rfqId,
      action: `status:${nextStatus}`,
      metadata: { opportunityId, reference: rfq.reference },
    });
    revalidatePath("/pipeline");
    revalidatePath(`/pipeline/${opportunityId}`);
    return { error: null };
  } catch (err) {
    return { error: pipelineErrorText(err, "Could not update RFQ status.") };
  }
}
