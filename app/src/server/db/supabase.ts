import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { normalizePersonName } from "@/server/normalize/name";
import type {
  AccountProfile, AuditEvent, Brand, BrandCompany, BrandRole, BrandWithRole, BudgetSettings, Company,
  CompanyDetail, CompanyListItem, CompanyListQuery, CompanyStatus, Contact, ContactListItem,
  ContactPatch, ContactReviewStatus, DashboardStats, DiscoveryFilters, DiscoveryJob,
  EmailVerificationResult, EnrichmentCandidate,
  Evidence, EvidenceWithSource, IcpSegment, JobOutcome, JobResult, NewAccountProfile, NewCompany,
  NewContact, NewIcpSegment, NewProviderAttempt, NewQualificationScore, NewSignal, NewTender,
  NewTenderRelevance, ProviderAttempt,
  ProviderPerformance, ProviderSettings, ProviderSettingsPatch, QualificationScore, Repository,
  ScoringConfig, Signal, SignalListItem, SignalStatus, Source, TargetConfig,
  Tender, TenderBrandRelevance, TenderDocument, TenderListItem, TenderListQuery, TenderRelevanceStatus,
} from "./types";

/* eslint-disable @typescript-eslint/no-explicit-any */

/**
 * Supabase/Postgres driver. Uses the SERVICE ROLE key (server-only) for
 * repository operations; RLS policies (see supabase/migrations) remain the
 * enforcement layer for any user-scoped access via the anon client.
 * Column mapping mirrors the SQL migration 1:1.
 */

const now = () => new Date().toISOString();

function brandFromRow(r: any): Brand {
  return {
    id: r.id, slug: r.slug, name: r.name, domain: r.domain ?? null, active: !!r.active,
    targetConfig: r.target_config as TargetConfig,
    scoringConfig: r.scoring_config as ScoringConfig, createdAt: r.created_at,
  };
}
function companyFromRow(r: any): Company {
  return {
    id: r.id, canonicalName: r.canonical_name, displayName: r.display_name,
    normalizedDomain: r.normalized_domain ?? null, website: r.website ?? null,
    countryCode: r.country_code ?? null, industry: r.industry ?? null,
    description: r.description ?? null, buyerType: r.buyer_type ?? null,
    buyingSignal: r.buying_signal ?? null, createdAt: r.created_at, updatedAt: r.updated_at,
  };
}
function brandCompanyFromRow(r: any): BrandCompany {
  return {
    brandId: r.brand_id, companyId: r.company_id, status: r.status,
    fitScore: r.fit_score ?? null, confidence: r.confidence ?? null,
    scoreExplanation: r.score_explanation ?? null, flags: r.flags ?? [],
    notes: r.notes ?? null, updatedAt: r.updated_at,
  };
}
function jobFromRow(r: any): DiscoveryJob {
  return {
    id: r.id, brandId: r.brand_id, brandName: r.brand_name ?? undefined,
    filters: r.filters as DiscoveryFilters, status: r.status, requestedCount: r.requested_count,
    foundCount: r.found_count, acceptedCount: r.accepted_count, duplicateCount: r.duplicate_count,
    rejectedCount: r.rejected_count, needsReviewCount: r.needs_review_count,
    error: r.error ?? null, attempts: r.attempts, maxAttempts: r.max_attempts,
    runAfter: r.run_after ?? null, lockedBy: r.locked_by ?? null, lockedAt: r.locked_at ?? null,
    createdBy: r.created_by ?? null, createdAt: r.created_at,
    startedAt: r.started_at ?? null, finishedAt: r.finished_at ?? null,
  };
}

function segmentFromRow(r: any): IcpSegment {
  return {
    id: r.id, brandId: r.brand_id, name: r.name, description: r.description ?? null,
    isActive: !!r.is_active,
    countries: r.countries ?? [], industries: r.industries ?? [], subIndustries: r.sub_industries ?? [],
    companyTypes: r.company_types ?? [], companySizes: r.company_sizes ?? [],
    buyerProfiles: r.buyer_profiles ?? [], productCategories: r.product_categories ?? [],
    exclusionCriteria: r.exclusion_criteria ?? [],
    scoringWeights: r.scoring_weights ?? null, createdBy: r.created_by ?? null,
    createdAt: r.created_at, updatedAt: r.updated_at,
  };
}

function accountProfileFromRow(r: any): AccountProfile {
  return {
    brandId: r.brand_id, companyId: r.company_id,
    businessModel: r.business_model ?? null, purchasingRelevance: r.purchasing_relevance ?? null,
    documentedProjects: r.documented_projects ?? [],
    expansionActivity: r.expansion_activity ?? null, procurementActivity: r.procurement_activity ?? null,
    sourcingInfo: r.sourcing_info ?? null, competitorInfo: r.competitor_info ?? null,
    confidence: r.confidence ?? null, researchedAt: r.researched_at ?? null,
    dataFreshnessAt: r.data_freshness_at ?? null, researchedBy: r.researched_by ?? null,
    createdAt: r.created_at, updatedAt: r.updated_at,
  };
}

function signalFromRow(r: any): Signal {
  return {
    id: r.id, brandId: r.brand_id, companyId: r.company_id, icpSegmentId: r.icp_segment_id ?? null,
    category: r.category, description: r.description, sourceId: r.source_id,
    publishedAt: r.published_at ?? null, detectedAt: r.detected_at,
    confidence: r.confidence ?? null, commercialRelevance: r.commercial_relevance ?? null,
    recommendedAction: r.recommended_action ?? null, status: r.status,
    expiresAt: r.expires_at ?? null, createdAt: r.created_at, updatedAt: r.updated_at,
  };
}

function contactFromRow(r: any): Contact {
  return {
    id: r.id, brandId: r.brand_id, companyId: r.company_id,
    fullName: r.full_name, role: r.role ?? null, department: r.department ?? null,
    profileUrl: r.profile_url ?? null, email: r.email ?? null, emailStatus: r.email_status,
    emailSourceId: r.email_source_id ?? null, verificationProvider: r.verification_provider ?? null,
    verifiedAt: r.verified_at ?? null, influence: r.influence ?? null, confidence: r.confidence ?? null,
    sourceId: r.source_id, reviewStatus: r.review_status,
    phone: r.phone ?? null, discoveredBy: r.discovered_by ?? null,
    flags: (r.flags as string[] | null) ?? [],
    createdAt: r.created_at, updatedAt: r.updated_at,
  };
}

function providerSettingsFromRow(r: any): ProviderSettings {
  return {
    provider: r.provider, label: r.label, kind: r.kind, costTier: r.cost_tier,
    enabled: !!r.enabled, costPerCallCents: r.cost_per_call_cents,
    monthlyLimitCents: r.monthly_limit_cents ?? null, dailyCallLimit: r.daily_call_limit ?? null,
    priority: r.priority, notes: r.notes ?? null, updatedAt: r.updated_at,
  };
}

function attemptFromRow(r: any): ProviderAttempt {
  return {
    id: r.id, brandId: r.brand_id ?? null, companyId: r.company_id ?? null,
    provider: r.provider, operation: r.operation, status: r.status,
    error: r.error ?? null, calls: r.calls, costCents: r.cost_cents, results: r.results,
    durationMs: r.duration_ms ?? null, detail: r.detail ?? {}, createdAt: r.created_at,
  };
}

function qualificationFromRow(r: any): QualificationScore {
  return {
    id: r.id, brandId: r.brand_id, companyId: r.company_id, icpSegmentId: r.icp_segment_id ?? null,
    icpFit: r.icp_fit ?? null, productRelevance: r.product_relevance ?? null,
    buyingIntent: r.buying_intent ?? null, contactQuality: r.contact_quality ?? null,
    evidenceConfidence: r.evidence_confidence ?? null, commercialPotential: r.commercial_potential ?? null,
    composite: r.composite ?? null, explanations: r.explanations ?? {},
    model: r.model, scoringVersion: r.scoring_version, computedAt: r.computed_at,
  };
}

export class SupabaseRepository implements Repository {
  readonly driver = "supabase" as const;
  private sb: SupabaseClient;

  constructor(url: string, serviceRoleKey: string) {
    this.sb = createClient(url, serviceRoleKey, {
      auth: { persistSession: false, autoRefreshToken: false },
    });
  }

  private must<T>(res: { data: T | null; error: any }): T {
    if (res.error) throw new Error(`Supabase: ${res.error.message}`);
    return res.data as T;
  }

  // ── auth / tenancy ──────────────────────────────────────────
  async getUserByEmail(email: string) {
    const r = this.must(await this.sb.from("profiles").select("*").eq("email", email.toLowerCase()).maybeSingle());
    if (!r) return null;
    return { id: (r as any).id, email: (r as any).email, name: (r as any).name ?? null, passwordHash: null };
  }

  async createUser(email: string, name: string | null, _passwordHash: string | null) {
    // In Supabase mode users are created via Supabase Auth (see scripts).
    // This inserts the profile row for a pre-provisioned auth user.
    const r = this.must(
      await this.sb.from("profiles").insert({ email: email.toLowerCase(), name }).select("id").single(),
    );
    return (r as any).id as string;
  }

  async addMembership(userId: string, brandId: string, role: BrandRole) {
    this.must(await this.sb.from("memberships").upsert({ user_id: userId, brand_id: brandId, role }));
  }

  async getUserMembership(userId: string, brandId: string) {
    const r = this.must(
      await this.sb.from("memberships").select("role").eq("user_id", userId).eq("brand_id", brandId).maybeSingle(),
    );
    return ((r as any)?.role as BrandRole) ?? null;
  }

  async getUserBrands(userId: string): Promise<BrandWithRole[]> {
    const rows = this.must(
      await this.sb.from("memberships").select("role, brands(*)").eq("user_id", userId),
    ) as any[];
    return rows.filter((m) => m.brands?.active).map((m) => ({ ...brandFromRow(m.brands), role: m.role as BrandRole }));
  }

  // ── brands ─────────────────────────────────────────────────
  async listBrands(): Promise<Brand[]> {
    const rows = this.must(await this.sb.from("brands").select("*").order("name")) as any[];
    return rows.map(brandFromRow);
  }

  async getBrand(idOrSlug: string): Promise<Brand | null> {
    // PostgREST validates the id.eq literal as UUID, so a slug like
    // "soley-b2b" in the OR clause would 400. Only compare id when the
    // value is actually a UUID.
    const isUuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(idOrSlug);
    let q = this.sb.from("brands").select("*");
    q = isUuid ? q.or(`id.eq.${idOrSlug},slug.eq.${idOrSlug}`) : q.eq("slug", idOrSlug);
    const r = this.must(await q.maybeSingle());
    return r ? brandFromRow(r) : null;
  }

  async upsertBrand(b: Omit<Brand, "id" | "createdAt"> & { id?: string }): Promise<string> {
    const r = this.must(
      await this.sb.from("brands").upsert({
        slug: b.slug, name: b.name, domain: b.domain, active: b.active,
        target_config: b.targetConfig, scoring_config: b.scoringConfig,
      }, { onConflict: "slug" }).select("id").single(),
    );
    return (r as any).id as string;
  }

  async updateBrandConfigs(id: string, targetConfig: TargetConfig, scoringConfig: ScoringConfig) {
    this.must(await this.sb.from("brands").update({ target_config: targetConfig, scoring_config: scoringConfig }).eq("id", id));
  }

  // ── companies ──────────────────────────────────────────────
  async findCompanyByDomain(domain: string): Promise<Company | null> {
    const r = this.must(await this.sb.from("companies").select("*").eq("normalized_domain", domain).maybeSingle());
    return r ? companyFromRow(r) : null;
  }

  async findCompanyByNameCountry(canonicalName: string, countryCode: string | null): Promise<Company | null> {
    let q = this.sb.from("companies").select("*").eq("canonical_name", canonicalName);
    q = countryCode ? q.eq("country_code", countryCode) : q.is("country_code", null);
    const r = this.must(await q.limit(1).maybeSingle());
    return r ? companyFromRow(r) : null;
  }

  async insertCompany(c: NewCompany): Promise<Company> {
    const r = this.must(await this.sb.from("companies").insert({
      canonical_name: c.canonicalName, display_name: c.displayName,
      normalized_domain: c.normalizedDomain, website: c.website, country_code: c.countryCode,
      industry: c.industry, description: c.description, buyer_type: c.buyerType, buying_signal: c.buyingSignal,
    }).select("*").single());
    return companyFromRow(r);
  }

  async updateCompany(brandId: string, companyId: string, patch: Partial<NewCompany>, actorId: string | null) {
    const row: any = {};
    const map: Record<string, string> = {
      canonicalName: "canonical_name", displayName: "display_name", normalizedDomain: "normalized_domain",
      website: "website", countryCode: "country_code", industry: "industry",
      description: "description", buyerType: "buyer_type", buyingSignal: "buying_signal",
    };
    for (const [k, col] of Object.entries(map)) if (k in patch) row[col] = (patch as any)[k];
    if (Object.keys(row).length === 0) return;
    row.updated_at = now();
    this.must(await this.sb.from("companies").update(row).eq("id", companyId));
    await this.insertAuditEvent({ actorId, brandId, entity: "company", entityId: companyId, action: "update", metadata: { patch } });
  }

  async getBrandCompany(brandId: string, companyId: string): Promise<BrandCompany | null> {
    const r = this.must(
      await this.sb.from("brand_companies").select("*").eq("brand_id", brandId).eq("company_id", companyId).maybeSingle(),
    );
    return r ? brandCompanyFromRow(r) : null;
  }

  async upsertBrandCompany(bc: Omit<BrandCompany, "updatedAt">) {
    this.must(await this.sb.from("brand_companies").upsert({
      brand_id: bc.brandId, company_id: bc.companyId, status: bc.status,
      fit_score: bc.fitScore, confidence: bc.confidence, score_explanation: bc.scoreExplanation,
      flags: bc.flags, notes: bc.notes, updated_at: now(),
    }, { onConflict: "brand_id,company_id" }));
  }

  async listBrandCompanies(brandId: string, q: CompanyListQuery): Promise<{ items: CompanyListItem[]; total: number }> {
    let query = this.sb.from("brand_companies")
      .select("status, fit_score, confidence, flags, companies(*)", { count: "exact" })
      .eq("brand_id", brandId);
    if (q.status) query = query.eq("status", q.status);
    if (q.country) query = query.eq("companies.country_code", q.country.toUpperCase());
    if (q.industry) query = query.ilike("companies.industry", `%${q.industry}%`);
    if (q.q) query = query.or(`display_name.ilike.%${q.q}%,normalized_domain.ilike.%${q.q}%,description.ilike.%${q.q}%`, { referencedTable: "companies" });
    const sortMap: Record<string, string> = { name: "companies.display_name", fit: "fit_score", confidence: "confidence", updated: "updated_at", country: "companies.country_code" };
    query = query.order(sortMap[q.sort ?? "updated"] ?? "updated_at", { ascending: q.dir === "asc", nullsFirst: false });
    const limit = Math.min(q.limit ?? 50, 1000);
    query = query.range(q.offset ?? 0, (q.offset ?? 0) + limit - 1);
    const res = await query;
    if (res.error) throw new Error(`Supabase: ${res.error.message}`);
    const items: CompanyListItem[] = (res.data as any[])
      .filter((r) => r.companies)
      .map((r) => ({
        ...companyFromRow(r.companies), brandStatus: r.status as CompanyStatus,
        fitScore: r.fit_score ?? null, confidence: r.confidence ?? null, flags: r.flags ?? [],
      }));
    return { items, total: res.count ?? items.length };
  }

  async getCompanyDetail(brandId: string, companyId: string): Promise<CompanyDetail | null> {
    const cRes = this.must(await this.sb.from("companies").select("*").eq("id", companyId).maybeSingle());
    const bcRes = this.must(
      await this.sb.from("brand_companies").select("*").eq("brand_id", brandId).eq("company_id", companyId).maybeSingle(),
    );
    if (!cRes || !bcRes) return null;
    const evRows = this.must(
      await this.sb.from("company_evidence").select("*, sources(source_url, provider)").eq("company_id", companyId).order("observed_at", { ascending: false }),
    ) as any[];
    const evidence: EvidenceWithSource[] = evRows.map((r) => ({
      id: r.id, companyId: r.company_id, sourceId: r.source_id ?? null,
      claimType: r.claim_type, claimText: r.claim_text, excerpt: r.excerpt ?? null,
      observedAt: r.observed_at, confidence: r.confidence ?? null,
      sourceUrl: r.sources?.source_url ?? null, sourceProvider: r.sources?.provider ?? null,
    }));
    const histRows = this.must(
      await this.sb.from("audit_events").select("*").eq("entity", "company").eq("entity_id", companyId)
        .order("created_at", { ascending: false }).limit(50),
    ) as any[];
    const history: AuditEvent[] = histRows.map((r) => ({
      id: r.id, actorId: r.actor_id ?? null, actorEmail: r.actor_email ?? null, brandId: r.brand_id ?? null,
      entity: r.entity, entityId: r.entity_id ?? null, action: r.action, metadata: r.metadata ?? {}, createdAt: r.created_at,
    }));
    return { ...companyFromRow(cRes), brand: brandCompanyFromRow(bcRes), evidence, history };
  }

  async setBrandCompanyStatus(brandId: string, companyIds: string[], status: CompanyStatus, actorId: string | null) {
    this.must(await this.sb.from("brand_companies").update({ status, updated_at: now() }).eq("brand_id", brandId).in("company_id", companyIds));
    for (const id of companyIds) {
      await this.insertAuditEvent({ actorId, brandId, entity: "company", entityId: id, action: `status:${status}`, metadata: {} });
    }
    return companyIds.length;
  }

  async setBrandCompanyNotes(brandId: string, companyId: string, notes: string, actorId: string | null) {
    this.must(await this.sb.from("brand_companies").update({ notes, updated_at: now() }).eq("brand_id", brandId).eq("company_id", companyId));
    await this.insertAuditEvent({ actorId, brandId, entity: "company", entityId: companyId, action: "note", metadata: { notes } });
  }

  // ── sources & evidence ─────────────────────────────────────
  async insertSource(s: Omit<Source, "id" | "accessedAt"> & { accessedAt?: string }): Promise<Source> {
    const accessedAt = s.accessedAt ?? now();
    const r = this.must(await this.sb.from("sources").insert({
      provider: s.provider, source_url: s.sourceUrl, accessed_at: accessedAt, title: s.title,
      source_type: s.sourceType, usage_rights: s.usageRights, job_id: s.jobId,
    }).select("id").single());
    return { id: (r as any).id, accessedAt, ...s };
  }

  async insertEvidence(e: Omit<Evidence, "id">): Promise<Evidence> {
    const r = this.must(await this.sb.from("company_evidence").insert({
      company_id: e.companyId, source_id: e.sourceId, claim_type: e.claimType,
      claim_text: e.claimText, excerpt: e.excerpt, observed_at: e.observedAt, confidence: e.confidence,
    }).select("id").single());
    return { id: (r as any).id, ...e };
  }

  async listBrandSources(brandId: string, limit = 100, offset = 0) {
    // PostgREST cannot embed brand_companies from sources/company_evidence
    // (no direct FK), so resolve the brand's company ids first, then read
    // evidence joined to its source and company.
    const bcs = this.must(await this.sb.from("brand_companies").select("company_id").eq("brand_id", brandId)) as any[];
    const companyIds = bcs.map((r) => r.company_id).filter(Boolean);
    if (companyIds.length === 0) return { items: [], total: 0 };
    const rows = this.must(await this.sb.from("company_evidence")
      .select("source_id, companies(display_name), sources(*)")
      .in("company_id", companyIds)
      .not("source_id", "is", null)) as any[];
    // One row per source (a source can back several evidence rows), newest first.
    const bySource = new Map<string, { source: any; companyName: string | null }>();
    for (const r of rows) {
      if (!r.sources || bySource.has(r.sources.id)) continue;
      bySource.set(r.sources.id, { source: r.sources, companyName: r.companies?.display_name ?? null });
    }
    const all = [...bySource.values()]
      .sort((a, b) => String(b.source.accessed_at).localeCompare(String(a.source.accessed_at)));
    const page = all.slice(offset, offset + limit);
    const items = page.map(({ source: s, companyName }) => ({
      id: s.id, provider: s.provider, sourceUrl: s.source_url ?? null, accessedAt: s.accessed_at,
      title: s.title ?? null, sourceType: s.source_type, usageRights: s.usage_rights ?? null,
      jobId: s.job_id ?? null,
      companyName,
    }));
    return { items, total: all.length };
  }

  // ── discovery jobs ─────────────────────────────────────────
  async createJob(brandId: string, filters: DiscoveryFilters, requestedCount: number, createdBy: string | null, maxAttempts: number): Promise<DiscoveryJob> {
    const r = this.must(await this.sb.from("discovery_jobs").insert({
      brand_id: brandId, filters, requested_count: requestedCount, created_by: createdBy, max_attempts: maxAttempts,
    }).select("*, brands(name)").single());
    await this.insertAuditEvent({ actorId: createdBy, brandId, entity: "discovery_job", entityId: (r as any).id, action: "create", metadata: { filters, requestedCount } });
    return jobFromRow({ ...(r as any), brand_name: (r as any).brands?.name });
  }

  async getJob(id: string): Promise<DiscoveryJob | null> {
    const r = this.must(await this.sb.from("discovery_jobs").select("*, brands(name)").eq("id", id).maybeSingle());
    return r ? jobFromRow({ ...(r as any), brand_name: (r as any).brands?.name }) : null;
  }

  async listJobs(brandId: string, limit = 50): Promise<DiscoveryJob[]> {
    const rows = this.must(
      await this.sb.from("discovery_jobs").select("*, brands(name)").eq("brand_id", brandId)
        .order("created_at", { ascending: false }).limit(limit),
    ) as any[];
    return rows.map((r) => jobFromRow({ ...r, brand_name: r.brands?.name }));
  }

  async claimNextJob(workerId: string, leaseSeconds: number): Promise<DiscoveryJob | null> {
    const leaseCutoff = new Date(Date.now() - leaseSeconds * 1000).toISOString();
    const candidates = this.must(await this.sb.from("discovery_jobs").select("id")
      .eq("status", "queued")
      .or(`run_after.is.null,run_after.lte.${now()}`)
      .or(`locked_at.is.null,locked_at.lte.${leaseCutoff}`)
      .order("created_at", { ascending: true }).limit(1)) as any[];
    if (!candidates.length) return null;
    const res = await this.sb.from("discovery_jobs").update({
      status: "running", locked_by: workerId, locked_at: now(),
    }).eq("id", candidates[0].id).eq("status", "queued").select("id");
    if (res.error || !res.data?.length) return null;
    await this.sb.rpc("increment_job_attempts", { p_job_id: candidates[0].id }).then(() => {});
    return this.getJob(candidates[0].id);
  }

  async releaseJobClaim(jobId: string, workerId: string) {
    this.must(await this.sb.from("discovery_jobs").update({ locked_by: null, locked_at: null }).eq("id", jobId).eq("locked_by", workerId));
  }

  async rescheduleJob(jobId: string, runAfter: string, error: string | null) {
    this.must(await this.sb.from("discovery_jobs").update({
      status: "queued", run_after: runAfter, error, locked_by: null, locked_at: null,
    }).eq("id", jobId));
  }

  async completeJob(jobId: string, counts: { found: number; accepted: number; duplicate: number; rejected: number; needsReview: number }) {
    this.must(await this.sb.from("discovery_jobs").update({
      status: "succeeded", found_count: counts.found, accepted_count: counts.accepted,
      duplicate_count: counts.duplicate, rejected_count: counts.rejected,
      needs_review_count: counts.needsReview, error: null, locked_by: null, locked_at: null, finished_at: now(),
    }).eq("id", jobId));
  }

  async failJob(jobId: string, error: string) {
    this.must(await this.sb.from("discovery_jobs").update({
      status: "failed", error, locked_by: null, locked_at: null, finished_at: now(),
    }).eq("id", jobId));
  }

  async insertJobResult(r: { jobId: string; companyId: string | null; outcome: JobOutcome; reason: string | null; identityKey: string }): Promise<boolean> {
    const res = await this.sb.from("job_results").upsert({
      job_id: r.jobId, company_id: r.companyId, outcome: r.outcome, reason: r.reason, identity_key: r.identityKey,
    }, { onConflict: "job_id,identity_key", ignoreDuplicates: true }).select("id");
    if (res.error) throw new Error(`Supabase: ${res.error.message}`);
    return (res.data?.length ?? 0) > 0;
  }

  async listJobResults(jobId: string, limit = 200): Promise<(JobResult & { companyName: string | null })[]> {
    const rows = this.must(
      await this.sb.from("job_results").select("*, companies(display_name)").eq("job_id", jobId)
        .order("created_at", { ascending: true }).limit(limit),
    ) as any[];
    return rows.map((r) => ({
      id: r.id, jobId: r.job_id, companyId: r.company_id ?? null, outcome: r.outcome,
      reason: r.reason ?? null, identityKey: r.identity_key, createdAt: r.created_at,
      companyName: r.companies?.display_name ?? null,
    }));
  }

  // ── audit & stats ──────────────────────────────────────────
  async insertAuditEvent(e: { actorId: string | null; brandId: string | null; entity: string; entityId: string | null; action: string; metadata?: Record<string, unknown> }) {
    let actorEmail: string | null = null;
    if (e.actorId) {
      const u = this.must(await this.sb.from("profiles").select("email").eq("id", e.actorId).maybeSingle());
      actorEmail = (u as any)?.email ?? null;
    }
    this.must(await this.sb.from("audit_events").insert({
      actor_id: e.actorId, actor_email: actorEmail, brand_id: e.brandId,
      entity: e.entity, entity_id: e.entityId, action: e.action, metadata: e.metadata ?? {},
    }));
  }

  async getDashboardStats(brandId: string): Promise<DashboardStats> {
    const bcs = this.must(await this.sb.from("brand_companies").select("status, company_id, companies(country_code)").eq("brand_id", brandId)) as any[];
    const byStatus: DashboardStats["byStatus"] = { new: 0, needs_review: 0, approved: 0, rejected: 0 };
    const countryCounts = new Map<string, number>();
    for (const r of bcs) {
      byStatus[r.status as CompanyStatus] = (byStatus[r.status as CompanyStatus] ?? 0) + 1;
      const c = r.companies?.country_code ?? "?";
      countryCounts.set(c, (countryCounts.get(c) ?? 0) + 1);
    }
    const byCountry = [...countryCounts.entries()].map(([country, count]) => ({ country, count }))
      .sort((a, b) => b.count - a.count).slice(0, 12);
    // Evidence providers for this brand's companies. PostgREST cannot embed
    // brand_companies from company_evidence (no direct FK), so filter by the
    // brand's company ids collected above instead.
    const companyIds = bcs.map((r: any) => r.company_id).filter(Boolean);
    const ev = companyIds.length
      ? (this.must(await this.sb.from("company_evidence")
          .select("company_id, sources(provider)")
          .in("company_id", companyIds)) as any[])
      : [];
    const providerMap = new Map<string, Set<string>>();
    for (const r of ev) {
      const p = r.sources?.provider ?? "unknown";
      if (!providerMap.has(p)) providerMap.set(p, new Set());
      providerMap.get(p)!.add(r.company_id);
    }
    const byProvider = [...providerMap.entries()].map(([provider, set]) => ({ provider, count: set.size }));
    const jobRows = this.must(await this.sb.from("discovery_jobs").select("status").eq("brand_id", brandId)) as any[];
    const jobs = { total: jobRows.length, queued: 0, running: 0, succeeded: 0, failed: 0 };
    for (const r of jobRows) (jobs as any)[r.status] = ((jobs as any)[r.status] ?? 0) + 1;
    const dupRows = this.must(await this.sb.from("job_results").select("id, discovery_jobs!inner(brand_id)")
      .eq("outcome", "duplicate").eq("discovery_jobs.brand_id", brandId)) as any[];
    const usageRows = this.must(await this.sb.from("provider_usage").select("provider, calls")) as any[];
    const usageMap = new Map<string, number>();
    for (const r of usageRows) usageMap.set(r.provider, (usageMap.get(r.provider) ?? 0) + r.calls);
    const recentJobs = await this.listJobs(brandId, 5);
    return {
      totalCompanies: bcs.length, byStatus, byCountry, byProvider, jobs,
      duplicates: dupRows.length,
      providerUsage: [...usageMap.entries()].map(([provider, calls]) => ({ provider, calls })),
      recentJobs,
    };
  }

  async recordProviderUsage(provider: string, calls: number) {
    const day = now().slice(0, 10);
    const existing = this.must(
      await this.sb.from("provider_usage").select("calls").eq("provider", provider).eq("day", day).maybeSingle(),
    ) as any;
    this.must(await this.sb.from("provider_usage").upsert({
      provider, day, calls: (existing?.calls ?? 0) + calls,
    }, { onConflict: "provider,day" }));
  }

  // ── ICP segments (Phase C) ─────────────────────────────────
  async listIcpSegments(brandId: string, opts?: { includeInactive?: boolean }): Promise<IcpSegment[]> {
    let q = this.sb.from("icp_segments").select("*").eq("brand_id", brandId).order("name");
    if (!opts?.includeInactive) q = q.eq("is_active", true);
    const rows = this.must(await q) as any[];
    return rows.map(segmentFromRow);
  }

  async getIcpSegment(brandId: string, segmentId: string): Promise<IcpSegment | null> {
    const r = this.must(
      await this.sb.from("icp_segments").select("*").eq("brand_id", brandId).eq("id", segmentId).maybeSingle(),
    );
    return r ? segmentFromRow(r) : null;
  }

  async createIcpSegment(seg: NewIcpSegment): Promise<IcpSegment> {
    // Unique (brand_id, name) violation surfaces as a thrown error.
    const r = this.must(await this.sb.from("icp_segments").insert({
      brand_id: seg.brandId, name: seg.name, description: seg.description, is_active: seg.isActive,
      countries: seg.countries, industries: seg.industries, sub_industries: seg.subIndustries,
      company_types: seg.companyTypes, company_sizes: seg.companySizes, buyer_profiles: seg.buyerProfiles,
      product_categories: seg.productCategories, exclusion_criteria: seg.exclusionCriteria,
      scoring_weights: seg.scoringWeights, created_by: seg.createdBy,
    }).select("*").single());
    return segmentFromRow(r);
  }

  async updateIcpSegment(brandId: string, segmentId: string, patch: Partial<Omit<NewIcpSegment, "brandId" | "createdBy">>): Promise<IcpSegment | null> {
    const map: Record<string, string> = {
      name: "name", description: "description", isActive: "is_active", countries: "countries",
      industries: "industries", subIndustries: "sub_industries", companyTypes: "company_types",
      companySizes: "company_sizes", buyerProfiles: "buyer_profiles", productCategories: "product_categories",
      exclusionCriteria: "exclusion_criteria", scoringWeights: "scoring_weights",
    };
    const row: any = {};
    for (const [k, col] of Object.entries(map)) if (k in patch) row[col] = (patch as any)[k];
    if (Object.keys(row).length === 0) return this.getIcpSegment(brandId, segmentId);
    row.updated_at = now();
    const r = this.must(
      await this.sb.from("icp_segments").update(row).eq("brand_id", brandId).eq("id", segmentId).select("*").maybeSingle(),
    );
    return r ? segmentFromRow(r) : null;
  }

  async setIcpSegmentActive(brandId: string, segmentId: string, active: boolean) {
    this.must(await this.sb.from("icp_segments").update({ is_active: active, updated_at: now() })
      .eq("brand_id", brandId).eq("id", segmentId));
  }

  // ── account profiles (Phase C) ─────────────────────────────
  async getAccountProfile(brandId: string, companyId: string): Promise<AccountProfile | null> {
    const r = this.must(
      await this.sb.from("account_profiles").select("*").eq("brand_id", brandId).eq("company_id", companyId).maybeSingle(),
    );
    return r ? accountProfileFromRow(r) : null;
  }

  async upsertAccountProfile(p: NewAccountProfile): Promise<AccountProfile> {
    const r = this.must(await this.sb.from("account_profiles").upsert({
      brand_id: p.brandId, company_id: p.companyId, business_model: p.businessModel,
      purchasing_relevance: p.purchasingRelevance, documented_projects: p.documentedProjects,
      expansion_activity: p.expansionActivity, procurement_activity: p.procurementActivity,
      sourcing_info: p.sourcingInfo, competitor_info: p.competitorInfo, confidence: p.confidence,
      researched_at: p.researchedAt, data_freshness_at: p.dataFreshnessAt, researched_by: p.researchedBy,
      updated_at: now(),
    }, { onConflict: "brand_id,company_id" }).select("*").single());
    return accountProfileFromRow(r);
  }

  async listAccountProfiles(brandId: string, opts?: { limit?: number; offset?: number }) {
    const limit = Math.min(opts?.limit ?? 100, 1000);
    const offset = opts?.offset ?? 0;
    const res = await this.sb.from("account_profiles")
      .select("*, companies(display_name)", { count: "exact" })
      .eq("brand_id", brandId)
      .order("updated_at", { ascending: false })
      .range(offset, offset + limit - 1);
    if (res.error) throw new Error(`Supabase: ${res.error.message}`);
    const items = (res.data as any[]).map((r) => ({
      ...accountProfileFromRow(r), companyName: r.companies?.display_name ?? null,
    }));
    return { items, total: res.count ?? items.length };
  }

  // ── signals (Phase C) ──────────────────────────────────────
  async createSignal(s: NewSignal): Promise<{ signal: Signal; created: boolean }> {
    const res = await this.sb.from("signals").upsert({
      brand_id: s.brandId, company_id: s.companyId, icp_segment_id: s.icpSegmentId,
      category: s.category, description: s.description, source_id: s.sourceId,
      published_at: s.publishedAt, detected_at: s.detectedAt ?? now(), confidence: s.confidence,
      commercial_relevance: s.commercialRelevance, recommended_action: s.recommendedAction,
      expires_at: s.expiresAt,
    }, { onConflict: "brand_id,company_id,source_id,category", ignoreDuplicates: true }).select("*");
    if (res.error) throw new Error(`Supabase: ${res.error.message}`);
    if (res.data && res.data.length > 0) return { signal: signalFromRow(res.data[0]), created: true };
    const existing = this.must(await this.sb.from("signals").select("*")
      .eq("brand_id", s.brandId).eq("company_id", s.companyId)
      .eq("source_id", s.sourceId).eq("category", s.category).single());
    return { signal: signalFromRow(existing), created: false };
  }

  async updateSignalStatus(brandId: string, signalId: string, status: SignalStatus) {
    this.must(await this.sb.from("signals").update({ status, updated_at: now() })
      .eq("brand_id", brandId).eq("id", signalId));
  }

  async listSignals(brandId: string, opts?: { status?: SignalStatus; companyId?: string; limit?: number; offset?: number }) {
    let q = this.sb.from("signals")
      .select("*, companies(display_name), sources(source_url)", { count: "exact" })
      .eq("brand_id", brandId)
      .order("detected_at", { ascending: false });
    if (opts?.status) q = q.eq("status", opts.status);
    if (opts?.companyId) q = q.eq("company_id", opts.companyId);
    const limit = Math.min(opts?.limit ?? 100, 1000);
    const offset = opts?.offset ?? 0;
    q = q.range(offset, offset + limit - 1);
    const res = await q;
    if (res.error) throw new Error(`Supabase: ${res.error.message}`);
    const items: SignalListItem[] = (res.data as any[]).map((r) => ({
      ...signalFromRow(r),
      companyName: r.companies?.display_name ?? null,
      sourceUrl: r.sources?.source_url ?? null,
    }));
    return { items, total: res.count ?? items.length };
  }

  async expireStaleSignals(at?: string): Promise<number> {
    const res = await this.sb.from("signals")
      .update({ status: "expired", updated_at: now() })
      .eq("status", "active")
      .not("expires_at", "is", null)
      .lte("expires_at", at ?? now())
      .select("id");
    if (res.error) throw new Error(`Supabase: ${res.error.message}`);
    return res.data?.length ?? 0;
  }

  // ── contacts (Phase C) ─────────────────────────────────────
  async createContact(c: NewContact): Promise<Contact> {
    if (c.emailStatus === "verified" && (!c.verificationProvider || !c.verifiedAt)) {
      throw new Error("email_status 'verified' requires verificationProvider and verifiedAt (genuine verifier response)");
    }
    // Unique (brand_id, company_id, normalized_name) violation surfaces as a thrown error.
    const r = this.must(await this.sb.from("contacts").insert({
      brand_id: c.brandId, company_id: c.companyId, full_name: normalizePersonName(c.fullName),
      role: c.role,
      department: c.department, profile_url: c.profileUrl, email: c.email,
      email_status: c.emailStatus, email_source_id: c.emailSourceId,
      verification_provider: c.verificationProvider, verified_at: c.verifiedAt,
      influence: c.influence, confidence: c.confidence, source_id: c.sourceId,
      review_status: c.reviewStatus, phone: c.phone ?? null, discovered_by: c.discoveredBy ?? null,
      flags: c.flags ?? [],
    }).select("*").single());
    return contactFromRow(r);
  }

  async updateContact(brandId: string, contactId: string, patch: ContactPatch): Promise<Contact | null> {
    if (patch.emailStatus === "verified") {
      const existing = this.must(
        await this.sb.from("contacts").select("verification_provider, verified_at")
          .eq("brand_id", brandId).eq("id", contactId).maybeSingle(),
      ) as any;
      const provider = patch.verificationProvider ?? existing?.verification_provider;
      const verifiedAt = patch.verifiedAt ?? existing?.verified_at;
      if (!provider || !verifiedAt) {
        throw new Error("email_status 'verified' requires verificationProvider and verifiedAt (genuine verifier response)");
      }
    }
    const map: Record<string, string> = {
      fullName: "full_name", role: "role", department: "department", profileUrl: "profile_url",
      email: "email", emailStatus: "email_status", emailSourceId: "email_source_id",
      verificationProvider: "verification_provider", verifiedAt: "verified_at",
      influence: "influence", confidence: "confidence", phone: "phone",
    };
    const row: any = {};
    for (const [k, col] of Object.entries(map)) {
      if (!(k in patch)) continue;
      const v = (patch as any)[k];
      row[col] = k === "fullName" && typeof v === "string" ? normalizePersonName(v) : v;
    }
    if (Object.keys(row).length === 0) {
      const cur = this.must(await this.sb.from("contacts").select("*").eq("brand_id", brandId).eq("id", contactId).maybeSingle());
      return cur ? contactFromRow(cur) : null;
    }
    row.updated_at = now();
    const r = this.must(
      await this.sb.from("contacts").update(row).eq("brand_id", brandId).eq("id", contactId).select("*").maybeSingle(),
    );
    return r ? contactFromRow(r) : null;
  }

  async listContacts(brandId: string, opts?: { companyId?: string; reviewStatus?: ContactReviewStatus; limit?: number; offset?: number }) {
    let q = this.sb.from("contacts")
      .select("*", { count: "exact" })
      .eq("brand_id", brandId)
      .order("created_at", { ascending: false });
    if (opts?.companyId) q = q.eq("company_id", opts.companyId);
    if (opts?.reviewStatus) q = q.eq("review_status", opts.reviewStatus);
    const limit = Math.min(opts?.limit ?? 100, 1000);
    const offset = opts?.offset ?? 0;
    q = q.range(offset, offset + limit - 1);
    const res = await q;
    if (res.error) throw new Error(`Supabase: ${res.error.message}`);
    const rows = (res.data ?? []) as any[];
    // contacts has no direct FK to companies (composite FK via brand_companies),
    // so company names are joined in application code.
    const companyIds = [...new Set(rows.map((r) => r.company_id as string))];
    const names = new Map<string, string>();
    if (companyIds.length > 0) {
      const comps = this.must(await this.sb.from("companies").select("id, display_name").in("id", companyIds)) as any[];
      for (const c of comps) names.set(c.id, c.display_name);
    }
    const items: ContactListItem[] = rows.map((r) => ({
      ...contactFromRow(r), companyName: names.get(r.company_id) ?? null,
    }));
    return { items, total: res.count ?? items.length };
  }

  async setContactReviewStatus(brandId: string, contactIds: string[], status: ContactReviewStatus, actorId: string | null) {
    this.must(await this.sb.from("contacts").update({ review_status: status, updated_at: now() })
      .eq("brand_id", brandId).in("id", contactIds));
    for (const id of contactIds) {
      await this.insertAuditEvent({ actorId, brandId, entity: "contact", entityId: id, action: `review:${status}`, metadata: {} });
    }
    return contactIds.length;
  }

  // ── provider engine (Phase D, PERMA) ───────────────────────
  async listProviderSettings(): Promise<ProviderSettings[]> {
    const rows = this.must(await this.sb.from("provider_settings").select("*")
      .order("priority", { ascending: true }).order("provider", { ascending: true })) as any[];
    return rows.map(providerSettingsFromRow);
  }

  async updateProviderSettings(provider: string, patch: ProviderSettingsPatch): Promise<ProviderSettings | null> {
    const map: Record<string, string> = {
      enabled: "enabled", costPerCallCents: "cost_per_call_cents",
      monthlyLimitCents: "monthly_limit_cents", dailyCallLimit: "daily_call_limit",
      priority: "priority", notes: "notes",
    };
    const row: any = {};
    for (const [k, col] of Object.entries(map)) {
      if (!(k in patch)) continue;
      row[col] = (patch as any)[k];
    }
    if (Object.keys(row).length > 0) {
      row.updated_at = now();
      const r = this.must(await this.sb.from("provider_settings").update(row)
        .eq("provider", provider).select("*").maybeSingle());
      return r ? providerSettingsFromRow(r) : null;
    }
    const cur = this.must(await this.sb.from("provider_settings").select("*").eq("provider", provider).maybeSingle());
    return cur ? providerSettingsFromRow(cur) : null;
  }

  async getBudgetSettings(): Promise<BudgetSettings> {
    // Service role: ensure the singleton exists (migration already seeds it).
    await this.sb.from("budget_settings").upsert({ id: true }, { onConflict: "id" });
    const r = this.must(await this.sb.from("budget_settings").select("*").eq("id", true).single()) as any;
    return {
      freeOnly: !!r.free_only, monthlyBudgetCents: r.monthly_budget_cents,
      dailyCallLimit: r.daily_call_limit ?? null, updatedBy: r.updated_by ?? null, updatedAt: r.updated_at,
    };
  }

  async updateBudgetSettings(
    patch: Partial<Pick<BudgetSettings, "freeOnly" | "monthlyBudgetCents" | "dailyCallLimit">>,
    actorId: string | null,
  ): Promise<BudgetSettings> {
    await this.getBudgetSettings();
    const row: any = { updated_by: actorId, updated_at: now() };
    if ("freeOnly" in patch) row.free_only = patch.freeOnly;
    if ("monthlyBudgetCents" in patch) row.monthly_budget_cents = patch.monthlyBudgetCents;
    if ("dailyCallLimit" in patch) row.daily_call_limit = patch.dailyCallLimit;
    this.must(await this.sb.from("budget_settings").update(row).eq("id", true));
    return this.getBudgetSettings();
  }

  async recordProviderAttempt(a: NewProviderAttempt): Promise<void> {
    this.must(await this.sb.from("provider_attempts").insert({
      brand_id: a.brandId, company_id: a.companyId, provider: a.provider,
      operation: a.operation, status: a.status, error: a.error, calls: a.calls,
      cost_cents: a.costCents, results: a.results, duration_ms: a.durationMs, detail: a.detail ?? {},
    }));
  }

  async listProviderAttempts(brandId: string, opts?: { provider?: string; limit?: number; offset?: number }) {
    let q = this.sb.from("provider_attempts").select("*", { count: "exact" })
      .eq("brand_id", brandId).order("created_at", { ascending: false });
    if (opts?.provider) q = q.eq("provider", opts.provider);
    const limit = Math.min(opts?.limit ?? 100, 1000);
    const offset = opts?.offset ?? 0;
    q = q.range(offset, offset + limit - 1);
    const res = await q;
    if (res.error) throw new Error(`Supabase: ${res.error.message}`);
    return { total: res.count ?? 0, items: (res.data as any[]).map(attemptFromRow) };
  }

  async getProviderPerformance(brandId: string): Promise<ProviderPerformance[]> {
    // Aggregated in application code; attempt/contact volumes per brand are
    // small by design (bounded enrichment runs).
    const attempts = this.must(await this.sb.from("provider_attempts")
      .select("provider, status, results, cost_cents").eq("brand_id", brandId).limit(10000)) as any[];
    const contacts = this.must(await this.sb.from("contacts")
      .select("discovered_by, review_status, email_status, sources(provider)")
      .eq("brand_id", brandId).limit(10000)) as any[];
    const stats = new Map<string, ProviderPerformance & { provider: string }>();
    const entry = (p: string) => {
      if (!stats.has(p)) {
        stats.set(p, {
          provider: p, attempts: 0, successes: 0, failures: 0, results: 0, costCents: 0,
          contactsDiscovered: 0, contactsApproved: 0, emailsVerified: 0,
          successRate: null, approvalRate: null, costPerApprovedContactCents: null,
        });
      }
      return stats.get(p)!;
    };
    for (const a of attempts) {
      const e = entry(a.provider);
      e.attempts += 1;
      if (a.status === "success") e.successes += 1;
      if (a.status === "failed") e.failures += 1;
      e.results += a.results ?? 0;
      e.costCents += a.cost_cents ?? 0;
    }
    for (const c of contacts) {
      const p = c.discovered_by ?? c.sources?.provider;
      if (!p) continue;
      const e = entry(p);
      e.contactsDiscovered += 1;
      if (c.review_status === "approved") e.contactsApproved += 1;
      if (c.email_status === "verified") e.emailsVerified += 1;
    }
    for (const e of stats.values()) {
      e.successRate = e.attempts > 0 ? e.successes / e.attempts : null;
      e.approvalRate = e.contactsDiscovered > 0 ? e.contactsApproved / e.contactsDiscovered : null;
      e.costPerApprovedContactCents = e.contactsApproved > 0 ? Math.round(e.costCents / e.contactsApproved) : null;
    }
    return [...stats.values()].sort((x, y) => x.provider.localeCompare(y.provider));
  }

  async getMonthlySpendCents(provider?: string): Promise<number> {
    const d = new Date();
    const monthStart = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), 1)).toISOString();
    let q = this.sb.from("provider_attempts")
      .select("cost_cents").gte("created_at", monthStart).limit(100000);
    if (provider) q = q.eq("provider", provider);
    const rows = this.must(await q) as any[];
    return rows.reduce((s, r) => s + (r.cost_cents ?? 0), 0);
  }

  async getDailyCalls(provider?: string): Promise<number> {
    const d = new Date();
    const dayStart = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate())).toISOString();
    let q = this.sb.from("provider_attempts").select("calls").gte("created_at", dayStart).limit(100000);
    if (provider) q = q.eq("provider", provider);
    const rows = this.must(await q) as any[];
    return rows.reduce((s, r) => s + (r.calls ?? 0), 0);
  }

  async findContactByEmail(brandId: string, email: string): Promise<Contact | null> {
    const r = this.must(await this.sb.from("contacts").select("*")
      .eq("brand_id", brandId).ilike("email", email).limit(1).maybeSingle());
    return r ? contactFromRow(r) : null;
  }

  async hasRecentAttempt(brandId: string, provider: string, companyId: string, operation: string, withinDays: number): Promise<boolean> {
    const since = new Date(Date.now() - withinDays * 24 * 3600 * 1000).toISOString();
    const r = this.must(await this.sb.from("provider_attempts").select("id")
      .eq("brand_id", brandId).eq("provider", provider).eq("company_id", companyId)
      .eq("operation", operation).eq("status", "success")
      .gte("created_at", since).limit(1));
    return (r as any[]).length > 0;
  }

  async listEnrichmentCandidates(brandId: string, opts?: { limit?: number; cooldownDays?: number }): Promise<EnrichmentCandidate[]> {
    const limit = Math.min(opts?.limit ?? 10, 100);
    const cooldownDays = opts?.cooldownDays ?? 7;
    const rows = this.must(await this.sb.from("brand_companies")
      .select("company_id, fit_score, status, companies(id, display_name, normalized_domain, website, created_at)")
      .eq("brand_id", brandId).neq("status", "rejected").limit(2000)) as any[];
    const withWeb = rows
      .map((r) => ({ fit: r.fit_score as number | null, c: r.companies as any }))
      .filter((x) => x.c && (x.c.normalized_domain || x.c.website));
    if (withWeb.length === 0) return [];
    const since = new Date(Date.now() - cooldownDays * 24 * 3600 * 1000).toISOString();
    const recent = this.must(await this.sb.from("provider_attempts")
      .select("company_id").eq("brand_id", brandId)
      .eq("operation", "contact_discovery").eq("status", "success")
      .gte("created_at", since).limit(10000)) as any[];
    const skip = new Set(recent.map((r) => r.company_id as string));
    return withWeb
      .filter((x) => !skip.has(x.c.id))
      .sort((a, b) => (b.fit ?? -1) - (a.fit ?? -1) || String(a.c.created_at).localeCompare(String(b.c.created_at)))
      .slice(0, limit)
      .map((x) => ({
        companyId: x.c.id as string, displayName: x.c.display_name as string,
        normalizedDomain: x.c.normalized_domain ?? null, website: x.c.website ?? null,
      }));
  }

  async applyEmailVerification(brandId: string, contactId: string, result: EmailVerificationResult): Promise<Contact | null> {
    // Email integrity (PERMA §5): verified_at is set ONLY on a genuine
    // 'verified' result; accept_all explicitly downgrades certainty.
    const r = this.must(await this.sb.from("contacts").update({
      email_status: result.status,
      verification_provider: result.provider,
      verified_at: result.status === "verified" ? now() : null,
      updated_at: now(),
    }).eq("brand_id", brandId).eq("id", contactId).select("*").maybeSingle());
    await this.insertAuditEvent({
      actorId: null, brandId, entity: "contact", entityId: contactId,
      action: `email_verification:${result.status}`,
      metadata: { provider: result.provider, detail: result.detail ?? null },
    });
    return r ? contactFromRow(r) : null;
  }

  // ── qualification scores (Phase C) ─────────────────────────
  async recordQualificationScore(qs: NewQualificationScore): Promise<QualificationScore> {
    const r = this.must(await this.sb.from("qualification_scores").insert({
      brand_id: qs.brandId, company_id: qs.companyId, icp_segment_id: qs.icpSegmentId,
      icp_fit: qs.icpFit, product_relevance: qs.productRelevance, buying_intent: qs.buyingIntent,
      contact_quality: qs.contactQuality, evidence_confidence: qs.evidenceConfidence,
      commercial_potential: qs.commercialPotential, composite: qs.composite,
      explanations: qs.explanations, model: qs.model, scoring_version: qs.scoringVersion,
      computed_at: qs.computedAt ?? now(),
    }).select("*").single());
    return qualificationFromRow(r);
  }

  async getLatestQualificationScore(brandId: string, companyId: string): Promise<QualificationScore | null> {
    const r = this.must(await this.sb.from("qualification_scores").select("*")
      .eq("brand_id", brandId).eq("company_id", companyId)
      .order("computed_at", { ascending: false }).limit(1).maybeSingle());
    return r ? qualificationFromRow(r) : null;
  }

  async listQualificationScores(brandId: string, companyId: string, limit = 50): Promise<QualificationScore[]> {
    const rows = this.must(await this.sb.from("qualification_scores").select("*")
      .eq("brand_id", brandId).eq("company_id", companyId)
      .order("computed_at", { ascending: false }).limit(Math.min(limit, 500))) as any[];
    return rows.map(qualificationFromRow);
  }

  // ── tenders (Phase E) ──────────────────────────────────────
  async upsertTender(t: NewTender): Promise<{ tender: Tender; created: boolean }> {
    let existing = this.must(
      await this.sb.from("tenders").select("*")
        .eq("portal", t.portal).eq("portal_tender_id", t.portalTenderId).maybeSingle(),
    ) as any;
    if (!existing && t.tenderRef) {
      const candidates = this.must(
        await this.sb.from("tenders").select("*")
          .eq("portal", t.portal).eq("procuring_entity", t.procuringEntity)
          .eq("tender_ref", t.tenderRef).limit(1),
      ) as any[];
      existing = candidates[0] ?? null;
    }
    const payload = {
      portal: t.portal, portal_tender_id: t.portalTenderId, tender_ref: t.tenderRef,
      ocid: t.ocid, title: t.title, description: t.description,
      procuring_entity: t.procuringEntity, company_id: t.companyId,
      country_code: t.countryCode, province: t.province, category: t.category,
      procurement_type: t.procurementType, status: t.status,
      published_at: t.publishedAt, closing_at: t.closingAt,
      estimated_value: t.estimatedValue, currency: t.currency, tender_url: t.tenderUrl,
      contact_name: t.contactName, contact_email: t.contactEmail, contact_phone: t.contactPhone,
      last_seen_at: now(), updated_at: now(),
    };
    if (!existing) {
      const r = this.must(
        await this.sb.from("tenders").insert(payload).select("*").single(),
      ) as any;
      return { tender: tenderFromRow(r), created: true };
    }
    const tracked: [string, string | null, string | null][] = [
      ["status", existing.status, t.status],
      ["closing_at", existing.closing_at, t.closingAt],
      ["published_at", existing.published_at, t.publishedAt],
    ];
    const events = tracked
      .filter(([, oldV, newV]) => (oldV ?? null) !== (newV ?? null) && newV != null)
      .map(([field, oldV, newV]) => ({ tender_id: existing.id, field, old_value: oldV ?? null, new_value: newV }));
    if (events.length) this.must(await this.sb.from("tender_events").insert(events));
    const r = this.must(
      await this.sb.from("tenders").update(payload).eq("id", existing.id).select("*").single(),
    ) as any;
    return { tender: tenderFromRow(r), created: false };
  }

  async insertTenderDocument(d: { tenderId: string; fileName: string | null; url: string }): Promise<void> {
    this.must(
      await this.sb.from("tender_documents")
        .upsert({ tender_id: d.tenderId, file_name: d.fileName, url: d.url }, { onConflict: "tender_id,url", ignoreDuplicates: true }),
    );
  }

  async upsertTenderRelevance(r: NewTenderRelevance): Promise<TenderBrandRelevance> {
    // Select-then-write (mirrors the SQLite driver): on existing rows only the
    // match data is refreshed — a human review decision (accepted / dismissed /
    // reviewed) is NEVER reset by a discovery rerun. Only inserts default to "new".
    const found = await this.sb.from("tender_brand_relevance")
      .select("*").eq("tender_id", r.tenderId).eq("brand_id", r.brandId).maybeSingle();
    if (found.error) throw new Error(`Supabase: ${found.error.message}`);
    if (found.data) {
      const row = this.must(
        await this.sb.from("tender_brand_relevance")
          .update({
            matched_categories: r.matchedCategories, matched_keywords: r.matchedKeywords,
            relevance: r.relevance, explanation: r.explanation, updated_at: now(),
          })
          .eq("id", (found.data as any).id)
          .select("*").single(),
      ) as any;
      return tenderRelevanceFromRow(row);
    }
    const row = this.must(
      await this.sb.from("tender_brand_relevance")
        .insert({
          tender_id: r.tenderId, brand_id: r.brandId,
          matched_categories: r.matchedCategories, matched_keywords: r.matchedKeywords,
          relevance: r.relevance, explanation: r.explanation,
          status: r.status ?? "new",
        })
        .select("*").single(),
    ) as any;
    return tenderRelevanceFromRow(row);
  }

  async setTenderRelevanceStatus(brandId: string, relevanceId: string, status: TenderRelevanceStatus): Promise<void> {
    this.must(
      await this.sb.from("tender_brand_relevance")
        .update({ status, updated_at: now() }).eq("id", relevanceId).eq("brand_id", brandId),
    );
  }

  async listTenders(opts: TenderListQuery): Promise<{ items: TenderListItem[]; total: number }> {
    const joinRelevance = !!(opts.brandId || opts.relevanceStatus || opts.minRelevance);
    let q = this.sb.from("tenders")
      .select("*, tender_brand_relevance(*)", { count: "exact" });
    if (joinRelevance) {
      q = this.sb.from("tenders")
        .select("*, tender_brand_relevance!inner(*)", { count: "exact" });
    }
    if (opts.brandId) q = q.eq("tender_brand_relevance.brand_id", opts.brandId);
    if (opts.relevanceStatus) q = q.eq("tender_brand_relevance.status", opts.relevanceStatus);
    if (opts.minRelevance) q = q.in("tender_brand_relevance.relevance",
      opts.minRelevance === "high" ? ["high"] : opts.minRelevance === "medium" ? ["high", "medium"] : ["high", "medium", "low"]);
    if (opts.status) q = q.eq("status", opts.status);
    if (opts.countryCode) q = q.eq("country_code", opts.countryCode);
    if (opts.category) q = q.or(`category.ilike.%${opts.category}%,title.ilike.%${opts.category}%`);
    if (opts.publishedAfter) q = q.gte("published_at", opts.publishedAfter);
    if (opts.closingBefore) q = q.lte("closing_at", opts.closingBefore);
    if (opts.closingAfter) q = q.gte("closing_at", opts.closingAfter);
    const limit = Math.min(opts.limit ?? 50, 500);
    const offset = opts.offset ?? 0;
    q = q.order("closing_at", { ascending: true, nullsFirst: false })
      .order("published_at", { ascending: false, nullsFirst: false })
      .range(offset, offset + limit - 1);
    const res = await q;
    if (res.error) throw new Error(`Supabase: ${res.error.message}`);
    const rows = (res.data ?? []) as any[];
    const tenderIds = rows.map((r) => r.id as string);
    const companyIds = [...new Set(rows.map((r) => r.company_id).filter(Boolean))] as string[];
    const docs = tenderIds.length
      ? this.must(await this.sb.from("tender_documents").select("*").in("tender_id", tenderIds)) as any[]
      : [];
    const comps = companyIds.length
      ? this.must(await this.sb.from("companies").select("id, display_name").in("id", companyIds)) as any[]
      : [];
    const docsByTender = new Map<string, any[]>();
    for (const d of docs) {
      const arr = docsByTender.get(d.tender_id) ?? [];
      arr.push(d);
      docsByTender.set(d.tender_id, arr);
    }
    const nameByCompany = new Map(comps.map((c) => [c.id as string, c.display_name as string]));
    const items: TenderListItem[] = rows.map((r) => {
      const relRows = (r.tender_brand_relevance ?? []) as any[];
      const rel = opts.brandId ? relRows.find((x) => x.brand_id === opts.brandId) ?? relRows[0] : relRows[0];
      const { tender_brand_relevance: _drop, ...tenderRow } = r;
      return {
        ...tenderFromRow(tenderRow),
        documents: (docsByTender.get(r.id) ?? []).map(tenderDocFromRow),
        relevance: rel ? tenderRelevanceFromRow(rel) : null,
        companyName: r.company_id ? nameByCompany.get(r.company_id) ?? null : null,
      };
    });
    return { items, total: res.count ?? items.length };
  }

  async findSourceByUrl(url: string): Promise<Source | null> {
    const r = this.must(
      await this.sb.from("sources").select("*").eq("source_url", url).limit(1).maybeSingle(),
    ) as any;
    return r ? sourceFromRow(r) : null;
  }
}

function sourceFromRow(r: any): Source {
  return {
    id: r.id, provider: r.provider, sourceUrl: r.source_url ?? null,
    accessedAt: r.accessed_at, title: r.title ?? null, sourceType: r.source_type,
    usageRights: r.usage_rights ?? null, jobId: r.job_id ?? null,
  };
}

function tenderFromRow(r: any): Tender {
  return {
    id: r.id, portal: r.portal, portalTenderId: r.portal_tender_id,
    tenderRef: r.tender_ref ?? null, ocid: r.ocid ?? null, title: r.title,
    description: r.description ?? null, procuringEntity: r.procuring_entity,
    companyId: r.company_id ?? null, countryCode: r.country_code ?? null,
    province: r.province ?? null, category: r.category ?? null,
    procurementType: r.procurement_type ?? null, status: r.status,
    publishedAt: r.published_at ?? null, closingAt: r.closing_at ?? null,
    estimatedValue: r.estimated_value ?? null, currency: r.currency ?? null,
    tenderUrl: r.tender_url ?? null, contactName: r.contact_name ?? null,
    contactEmail: r.contact_email ?? null, contactPhone: r.contact_phone ?? null,
    firstSeenAt: r.first_seen_at, lastSeenAt: r.last_seen_at,
    createdAt: r.created_at, updatedAt: r.updated_at,
  };
}

function tenderDocFromRow(r: any): TenderDocument {
  return { id: r.id, tenderId: r.tender_id, fileName: r.file_name ?? null, url: r.url, createdAt: r.created_at };
}

function tenderRelevanceFromRow(r: any): TenderBrandRelevance {
  return {
    id: r.id, tenderId: r.tender_id, brandId: r.brand_id,
    matchedCategories: Array.isArray(r.matched_categories) ? r.matched_categories : [],
    matchedKeywords: Array.isArray(r.matched_keywords) ? r.matched_keywords : [],
    relevance: r.relevance ?? null, explanation: r.explanation ?? null,
    status: r.status, createdAt: r.created_at, updatedAt: r.updated_at,
  };
}
