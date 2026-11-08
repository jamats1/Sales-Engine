import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import type {
  AuditEvent, Brand, BrandCompany, BrandRole, BrandWithRole, Company, CompanyDetail,
  CompanyListItem, CompanyListQuery, CompanyStatus, DashboardStats, DiscoveryFilters,
  DiscoveryJob, Evidence, EvidenceWithSource, JobOutcome, JobResult, NewCompany,
  Repository, ScoringConfig, Source, TargetConfig,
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
    const r = this.must(
      await this.sb.from("brands").select("*").or(`id.eq.${idOrSlug},slug.eq.${idOrSlug}`).maybeSingle(),
    );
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
}
