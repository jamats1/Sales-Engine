"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { signIn, signOut, setActiveBrandCookie } from "@/server/auth/session";
import { requireActionContext } from "@/server/guard";
import { getRepository } from "@/server/db";
import { processOneJob } from "@/server/jobs/runner";
import type { CompanyStatus, DiscoveryFilters } from "@/server/db/types";
import { isValidCountryCode } from "@/lib/countries";
import { getEnv } from "@/env";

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
  provider: z.enum(["csv", "google_cse", "wikidata"]),
  geography: z.string().min(1).max(200),
  niche: z.string().max(300).default(""),
  buyerType: z.string().max(200).default(""),
  requestedCount: z.coerce.number().int().min(1).max(500).default(25),
  csvContent: z.string().max(2_000_000).optional(),
  csvFileName: z.string().max(300).optional(),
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
  const filters: DiscoveryFilters = {
    provider: d.provider, geography: d.geography, niche: d.niche,
    buyerType: d.buyerType, csvContent: d.csvContent, csvFileName: d.csvFileName,
  };
  const repo = getRepository();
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
