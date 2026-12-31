import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { normalizePersonName } from "@/server/normalize/name";
import { emailSupabaseMethods } from "./email-supabase";
import type { BusinessProfile } from "@/server/business-profile";
import type {
  AccountProfile, AuditEvent, Brand, BrandCompany, BrandRole, BrandWithRole, BudgetSettings, CatalogLink,
  Company,
  CompanyDetail, CompanyListItem, CompanyListQuery, CompanyStatus, Contact, ContactListItem,
  ContactPatch, ContactReviewStatus, DashboardStats, DiscoveryFilters, DiscoveryJob,
  EmailVerificationResult, EnrichmentCandidate,
  Evidence, EvidenceWithSource, IcpSegment, JobOutcome, JobResult, NewAccountProfile, NewCatalogLink, NewCompany,
  NewContact, NewIcpSegment, NewProviderAttempt, NewQualificationScore, NewSignal, NewTender,
  NewTenderRelevance, ProviderAttempt,
  ProviderPerformance, ProviderSettings, ProviderSettingsPatch, QualificationScore, Repository,
  Product, NewProduct, NewCompanyProductMatch, CompanyProductMatchItem,
  DraftReviewStatus, NewPersonalizedEmailDraft, PersonalizedEmailDraftItem,
  QualityEntityType, QualityReviewStatus, QualityDisposition, NewQualityValidation, QualityValidationItem,
  ScoringConfig, Signal, SignalListItem, SignalStatus, Source, TargetConfig,
  Tender, TenderBrandRelevance, TenderDocument, TenderListItem, TenderListQuery, TenderRelevanceStatus,
  NewSupplierRegistrationOpportunity, NewSupplierRegistrationRequirement, NewSupplierRegistrationRelevance,
  NewSupplierDocument, NewSupplierRegistrationApplication, SupplierRegistrationOpportunity,
  SupplierRegistrationRequirement, SupplierRegistrationBrandRelevance, SupplierDocument,
  SupplierRegistrationApplication, DocumentCoverage, SupplierRegistrationEvent, RegistrationListQuery,
  RegistrationApplicationStatus,
  ContractAward, NewContractAward, AwardLot, NewAwardLot, CompanyRole, CompanyRoleRecord,
  ProductCategory, ProductRequirement, NewProductRequirement, DemandClass, ResearchTask,
  ResearchTaskStatus, BuyerAuthorityClass, ConfidenceLevel,
  CommercialOpportunity, NewCommercialOpportunity, OpportunityPatch, OpportunityStage,
  OpportunityOrigin, OpportunityEvent, Rfq, NewRfq, RfqStatus,
  Quotation, NewQuotation, QuotationStatus, QuotationPatch, Order, NewOrder,
  ManufacturerCapability, NewManufacturerCapability, ManufacturerAttributes,
  SupplierMatch, NewSupplierMatch, SupplierMatchStatus,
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
    scoringConfig: r.scoring_config as ScoringConfig,
    businessProfile: (r.business_profile ?? undefined) as BusinessProfile | undefined,
    createdAt: r.created_at,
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
    publishedTitle: r.published_title ?? null,
    authorityClass: (r.authority_class as Contact["authorityClass"]) ?? null,
    authorityConfidence: (r.authority_confidence as Contact["authorityConfidence"]) ?? null,
    authoritySourceId: r.authority_source_id ?? null,
    authorityClassifiedAt: r.authority_classified_at ?? null,
    authorityVerifiedAt: r.authority_verified_at ?? null,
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

  async createUser(email: string, name: string | null, password: string) {
    // Creates a REAL, login-capable Supabase Auth identity (this.sb already
    // holds the service-role client — the only kind that can call
    // auth.admin.*). A user created any other way (e.g. just a profiles
    // row) could never actually sign in, which is what the old version of
    // this method silently did.
    const { data, error } = await this.sb.auth.admin.createUser({
      email: email.toLowerCase(), password, email_confirm: true,
    });
    if (error) throw new Error(`Supabase: ${error.message}`);
    const userId = data.user!.id;
    this.must(await this.sb.from("profiles").upsert({ id: userId, email: email.toLowerCase(), name }));
    return userId;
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

  async listBrandMembers(brandId: string) {
    const rows = this.must(
      await this.sb.from("memberships").select("user_id, role, profiles(email, name)").eq("brand_id", brandId),
    ) as any[];
    return rows
      .filter((r) => r.profiles)
      .map((r) => ({ userId: r.user_id, email: r.profiles.email, name: r.profiles.name ?? null, role: r.role as BrandRole }))
      .sort((a, b) => a.email.localeCompare(b.email));
  }

  async updateMembershipRole(userId: string, brandId: string, role: BrandRole) {
    this.must(await this.sb.from("memberships").update({ role }).eq("user_id", userId).eq("brand_id", brandId));
  }

  async removeMembership(userId: string, brandId: string) {
    this.must(await this.sb.from("memberships").delete().eq("user_id", userId).eq("brand_id", brandId));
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
        business_profile: b.businessProfile ?? null,
      }, { onConflict: "slug" }).select("id").single(),
    );
    return (r as any).id as string;
  }

  async updateBrandConfigs(id: string, targetConfig: TargetConfig, scoringConfig: ScoringConfig) {
    this.must(await this.sb.from("brands").update({ target_config: targetConfig, scoring_config: scoringConfig }).eq("id", id));
  }

  async updateBusinessProfile(id: string, profile: BusinessProfile) {
    this.must(await this.sb.from("brands").update({ business_profile: profile }).eq("id", id));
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

  async countCompanies(): Promise<number> {
    const r = await this.sb.from("companies").select("id", { count: "exact", head: true });
    if (r.error) throw new Error(`Supabase: ${r.error.message}`);
    return r.count ?? 0;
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
    // Filters on the embedded companies table only remove parent rows when the
    // embed is an inner join. Without `!inner`, PostgREST applies the filter
    // to the embedded rows after parent pagination: a small page can return
    // zero matched companies while `total` still counts every brand company,
    // and paginated company search silently misses matches. Use an inner join
    // whenever any filter targets the embedded companies table.
    const filtersCompany = Boolean(q.country || q.industry || q.q);
    let query = this.sb.from("brand_companies")
      .select(`status, fit_score, confidence, flags, companies${filtersCompany ? "!inner" : ""}(*)`, { count: "exact" })
      .eq("brand_id", brandId);
    if (q.status) query = query.eq("status", q.status);
    if (q.country) query = query.eq("companies.country_code", q.country.toUpperCase());
    if (q.industry) query = query.ilike("companies.industry", `%${q.industry}%`);
    if (q.q) query = query.or(`display_name.ilike.%${q.q}%,normalized_domain.ilike.%${q.q}%,description.ilike.%${q.q}%`, { referencedTable: "companies" });
    const sortMap: Record<string, string> = { name: "companies.display_name", fit: "fit_score", confidence: "confidence", updated: "updated_at", country: "companies.country_code" };
    // PostgREST cannot order by an embedded table's column in this position
    // ("failed to parse order"), and the SQLite driver sorts in application
    // code — so embedded-column sorts (name, country) are applied below in
    // JS after the page is fetched. Local columns still sort in the query.
    const sortKey = q.sort ?? "updated";
    const localSort = sortKey === "name" || sortKey === "country" ? "updated_at" : (sortMap[sortKey] ?? "updated_at");
    query = query.order(localSort, { ascending: q.dir === "asc", nullsFirst: false });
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
    if (sortKey === "name" || sortKey === "country") {
      const dir = q.dir === "asc" ? 1 : -1;
      const val = (i: CompanyListItem) => (sortKey === "name" ? i.displayName : i.countryCode) ?? "";
      items.sort((a, b) => val(a).localeCompare(val(b)) * dir);
    }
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

  // ── catalog links (Phase 4) ─────────────────────────────────
  async listCatalogLinks(brandId: string): Promise<CatalogLink[]> {
    const rows = this.must(await this.sb.from("catalog_links").select("*").eq("brand_id", brandId).order("label")) as any[];
    return rows.map((r) => ({
      id: r.id, brandId: r.brand_id, label: r.label, url: r.url,
      industryTag: r.industry_tag ?? null, isDefault: !!r.is_default, createdAt: r.created_at,
    }));
  }

  async createCatalogLink(c: NewCatalogLink): Promise<string> {
    const r = this.must(await this.sb.from("catalog_links").insert({
      brand_id: c.brandId, label: c.label, url: c.url, industry_tag: c.industryTag, is_default: c.isDefault,
    }).select("id").single());
    return (r as any).id as string;
  }

  async deleteCatalogLink(brandId: string, id: string) {
    this.must(await this.sb.from("catalog_links").delete().eq("brand_id", brandId).eq("id", id));
  }

  // ── product catalog & matching (Phase 7) ───────────────────
  async listProducts(brandId: string): Promise<Product[]> {
    const rows = this.must(
      await this.sb.from("products").select("*").eq("brand_id", brandId).order("catalog_name").order("category"),
    ) as any[];
    return rows.map((r) => ({
      id: r.id, brandId: r.brand_id, catalogName: r.catalog_name, category: r.category,
      description: r.description, industries: r.industries ?? [],
      sourceUrl: r.source_url ?? null, createdAt: r.created_at,
    }));
  }

  async createProduct(p: NewProduct): Promise<string> {
    const r = this.must(await this.sb.from("products").insert({
      brand_id: p.brandId, catalog_name: p.catalogName, category: p.category,
      description: p.description, industries: p.industries, source_url: p.sourceUrl,
    }).select("id").single());
    return (r as any).id as string;
  }

  async replaceCompanyProductMatches(brandId: string, companyId: string, matches: NewCompanyProductMatch[]): Promise<void> {
    this.must(
      await this.sb.from("company_product_matches").delete().eq("brand_id", brandId).eq("company_id", companyId),
    );
    if (matches.length === 0) return;
    this.must(
      await this.sb.from("company_product_matches").insert(
        matches.map((m) => ({
          brand_id: m.brandId, company_id: m.companyId, product_id: m.productId,
          classification: m.classification, match_score: m.matchScore,
          reasoning: m.reasoning, recommended_approach: m.recommendedApproach,
        })),
      ),
    );
  }

  async listCompanyProductMatches(brandId: string, companyId: string): Promise<CompanyProductMatchItem[]> {
    const rows = this.must(
      await this.sb.from("company_product_matches")
        .select("*, products(category, catalog_name, source_url)")
        .eq("brand_id", brandId).eq("company_id", companyId)
        .order("match_score", { ascending: false }),
    ) as any[];
    return rows.map((r) => ({
      id: r.id, brandId: r.brand_id, companyId: r.company_id, productId: r.product_id,
      classification: r.classification, matchScore: r.match_score, reasoning: r.reasoning,
      recommendedApproach: r.recommended_approach ?? null, computedAt: r.computed_at,
      productCategory: r.products?.category ?? "", productCatalogName: r.products?.catalog_name ?? "",
      productSourceUrl: r.products?.source_url ?? null,
    }));
  }

  // ── personalized email drafts (Phase 7) ────────────────────
  async createPersonalizedEmailDraft(d: NewPersonalizedEmailDraft): Promise<string> {
    const r = this.must(await this.sb.from("personalized_email_drafts").insert({
      brand_id: d.brandId, company_id: d.companyId, contact_id: d.contactId, campaign_id: d.campaignId,
      subject: d.subject, body: d.body, basis: d.basis,
    }).select("id").single());
    return (r as any).id as string;
  }

  async listPersonalizedEmailDrafts(brandId: string, opts?: { campaignId?: string; companyId?: string; reviewStatus?: DraftReviewStatus; limit?: number }): Promise<PersonalizedEmailDraftItem[]> {
    let q = this.sb.from("personalized_email_drafts")
      .select("*, companies(display_name), contacts(full_name, email)")
      .eq("brand_id", brandId)
      .order("generated_at", { ascending: false })
      .limit(opts?.limit ?? 200);
    if (opts?.campaignId) q = q.eq("campaign_id", opts.campaignId);
    if (opts?.companyId) q = q.eq("company_id", opts.companyId);
    if (opts?.reviewStatus) q = q.eq("review_status", opts.reviewStatus);
    const rows = this.must(await q) as any[];
    return rows.map((r) => ({
      id: r.id, brandId: r.brand_id, companyId: r.company_id, contactId: r.contact_id ?? null,
      campaignId: r.campaign_id ?? null, subject: r.subject, body: r.body, basis: r.basis,
      reviewStatus: r.review_status, reviewedBy: r.reviewed_by ?? null, reviewedAt: r.reviewed_at ?? null,
      generatedAt: r.generated_at, companyName: r.companies?.display_name ?? "", contactName: r.contacts?.full_name ?? null,
      contactEmail: r.contacts?.email ?? null,
    }));
  }

  async reviewPersonalizedEmailDraft(brandId: string, draftId: string, status: DraftReviewStatus, actorId: string | null, edited?: { subject: string; body: string }): Promise<void> {
    const patch: Record<string, unknown> = { review_status: status, reviewed_by: actorId, reviewed_at: now() };
    if (edited) { patch.subject = edited.subject; patch.body = edited.body; }
    this.must(await this.sb.from("personalized_email_drafts").update(patch).eq("brand_id", brandId).eq("id", draftId));
  }

  // ── autonomous quality control (Phase 8) ───────────────────
  async createQualityValidation(v: NewQualityValidation): Promise<string> {
    const r = this.must(await this.sb.from("quality_validations").insert({
      brand_id: v.brandId, entity_type: v.entityType, entity_id: v.entityId,
      validation_version: v.validationVersion, checks_performed: v.checksPerformed,
      confidence_score: v.confidenceScore, detected_issues: v.detectedIssues,
      proposed_corrections: v.proposedCorrections, evidence_refs: v.evidenceRefs,
      recommended_disposition: v.recommendedDisposition,
    }).select("id").single());
    return (r as any).id as string;
  }

  async listQualityValidations(brandId: string, opts?: { entityType?: QualityEntityType; entityId?: string; reviewStatus?: QualityReviewStatus; disposition?: QualityDisposition; limit?: number }): Promise<QualityValidationItem[]> {
    let q = this.sb.from("quality_validations").select("*").eq("brand_id", brandId)
      .order("validated_at", { ascending: false }).limit(opts?.limit ?? 500);
    if (opts?.entityType) q = q.eq("entity_type", opts.entityType);
    if (opts?.entityId) q = q.eq("entity_id", opts.entityId);
    if (opts?.reviewStatus) q = q.eq("review_status", opts.reviewStatus);
    if (opts?.disposition) q = q.eq("recommended_disposition", opts.disposition);
    const rows = this.must(await q) as any[];

    const companyIds = rows.filter((r) => r.entity_type === "company").map((r) => r.entity_id);
    const contactIds = rows.filter((r) => r.entity_type === "contact").map((r) => r.entity_id);
    const names = new Map<string, string>();
    if (companyIds.length) {
      const crows = this.must(await this.sb.from("companies").select("id, display_name").in("id", companyIds)) as any[];
      for (const c of crows) names.set(c.id, c.display_name);
    }
    if (contactIds.length) {
      const crows = this.must(await this.sb.from("contacts").select("id, full_name").in("id", contactIds)) as any[];
      for (const c of crows) names.set(c.id, c.full_name);
    }

    return rows.map((r) => ({
      id: r.id, brandId: r.brand_id, entityType: r.entity_type, entityId: r.entity_id,
      validationVersion: r.validation_version, checksPerformed: r.checks_performed ?? [],
      confidenceScore: r.confidence_score, detectedIssues: r.detected_issues ?? [],
      proposedCorrections: r.proposed_corrections ?? [], evidenceRefs: r.evidence_refs ?? [],
      recommendedDisposition: r.recommended_disposition, reviewStatus: r.review_status,
      reviewedBy: r.reviewed_by ?? null, reviewedAt: r.reviewed_at ?? null, validatedAt: r.validated_at,
      entityName: names.get(r.entity_id) ?? "(unknown)",
    }));
  }

  async reviewQualityValidation(brandId: string, validationId: string, status: "accepted" | "rejected", actorId: string | null): Promise<void> {
    this.must(await this.sb.from("quality_validations").update({
      review_status: status, reviewed_by: actorId, reviewed_at: now(),
    }).eq("brand_id", brandId).eq("id", validationId));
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
      influence: "influence", confidence: "confidence", phone: "phone", flags: "flags",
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

  async sumAiUsageByFeature(brandId: string, sinceIso: string) {
    // Aggregated in application code, same convention as
    // getProviderPerformance below — attempt volumes per brand are small
    // by design (bounded enrichment/completion runs).
    const rows = this.must(await this.sb.from("provider_attempts")
      .select("detail")
      .eq("brand_id", brandId).eq("operation", "ai_completion").gte("created_at", sinceIso)
      .limit(10000)) as { detail: Record<string, unknown> }[];
    const byFeature = new Map<string, { calls: number; inputTokens: number; outputTokens: number }>();
    for (const row of rows) {
      const feature = row.detail?.feature;
      if (typeof feature !== "string") continue;
      const entry = byFeature.get(feature) ?? { calls: 0, inputTokens: 0, outputTokens: 0 };
      entry.calls += 1;
      entry.inputTokens += Number(row.detail.inputTokens ?? 0);
      entry.outputTokens += Number(row.detail.outputTokens ?? 0);
      byFeature.set(feature, entry);
    }
    return [...byFeature.entries()].map(([feature, v]) => ({ feature, ...v }));
  }

  async getProviderPerformance(brandId: string): Promise<ProviderPerformance[]> {
    // Aggregated in application code; attempt/contact volumes per brand are
    // small by design (bounded enrichment runs).
    const attempts = this.must(await this.sb.from("provider_attempts")
      .select("provider, status, results, cost_cents").eq("brand_id", brandId).limit(10000)) as any[];
    // contacts has three FKs to sources (source_id, email_source_id,
    // authority_source_id), so embedding sources here is ambiguous for
    // PostgREST. Resolve the provider per source id in application code.
    const contacts = this.must(await this.sb.from("contacts")
      .select("discovered_by, review_status, email_status, source_id")
      .eq("brand_id", brandId).limit(10000)) as any[];
    const sourceIds = [...new Set(contacts.map((c) => c.source_id as string).filter(Boolean))];
    const providerBySource = new Map<string, string>();
    if (sourceIds.length > 0) {
      const srcs = this.must(await this.sb.from("sources").select("id, provider").in("id", sourceIds)) as any[];
      for (const s of srcs) providerBySource.set(s.id, s.provider);
    }
    for (const c of contacts) (c as any).sources = { provider: providerBySource.get(c.source_id) ?? null };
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
    if (opts.brandId) {
      q = q.eq("tender_brand_relevance.brand_id", opts.brandId);
      // A relevance row is persisted for every tender a brand's keyword
      // profile was ever checked against, including non-matches (so the
      // dashboard can explain "why wasn't this relevant" later) - see
      // relevance.ts's own doc comment: "null -> no match: NOT relevant,
      // never surfaced as an opportunity." Without this, every brand's
      // "Tenders" list silently included every OTHER brand's non-matches
      // too (same generic government tenders - road construction, water
      // infrastructure - showing up regardless of which brand's profile
      // actually matched), which is what looked like cross-brand data
      // leakage even though the rows were correctly brand-scoped underneath.
      q = q.not("tender_brand_relevance.relevance", "is", null);
    }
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

  // ── supplier registration (Phase F) ────────────────────────

  async upsertRegistrationOpportunity(o: NewSupplierRegistrationOpportunity) {
    const base = {
      country_code: o.countryCode, region: o.region, jurisdiction: o.jurisdiction,
      institution: o.institution, portal_name: o.portalName,
      registration_url: o.registrationUrl, instructions_url: o.instructionsUrl,
      supplier_category: o.supplierCategory, commodity_codes: o.commodityCodes,
      eligibility_class: o.eligibilityClass,
      accepted_supplier_countries: o.acceptedSupplierCountries,
      local_incorporation_required: o.localIncorporationRequired,
      local_representative_required: o.localRepresentativeRequired,
      local_tax_registration_required: o.localTaxRegistrationRequired,
      international_bank_accepted: o.internationalBankAccepted,
      local_language_required: o.localLanguageRequired,
      required_certifications: o.requiredCertifications,
      registration_fee_amount: o.registrationFeeAmount,
      registration_fee_currency: o.registrationFeeCurrency,
      registration_duration: o.registrationDuration, renewal_notes: o.renewalNotes,
      registration_model: o.registrationModel, opens_at: o.opensAt, closes_at: o.closesAt,
      verification_status: o.verificationStatus,
    };
    const found = await this.sb.from("supplier_registration_opportunities")
      .select("*").eq("country_code", o.countryCode).eq("institution", o.institution)
      .eq("supplier_category", o.supplierCategory).maybeSingle();
    if (found.error) throw new Error(`Supabase: ${found.error.message}`);
    const watched: [keyof NewSupplierRegistrationOpportunity, string][] = [
      ["eligibilityClass", "eligibility_class"], ["registrationModel", "registration_model"],
      ["closesAt", "closes_at"], ["verificationStatus", "verification_status"],
    ];
    if (found.data) {
      const ex = found.data as any;
      // Evidence fields are never cleared by a null incoming value.
      const row = this.must(
        await this.sb.from("supplier_registration_opportunities")
          .update({
            ...base,
            source_id: o.sourceId ?? ex.source_id,
            last_checked_at: o.lastCheckedAt ?? ex.last_checked_at,
            updated_at: now(),
          })
          .eq("id", ex.id).select("*").single(),
      ) as any;
      for (const [key, col] of watched) {
        const oldV = ex[col] === null || ex[col] === undefined ? null : String(ex[col]);
        const newRaw = o[key] as unknown;
        const newV = newRaw === null || newRaw === undefined ? null : String(newRaw);
        if (oldV !== newV) {
          this.must(await this.sb.from("supplier_registration_events").insert({
            opportunity_id: ex.id, brand_id: null, field: col, old_value: oldV, new_value: newV,
          }).select("id").single());
        }
      }
      return { opportunity: sroFromRow(row), created: false };
    }
    const row = this.must(
      await this.sb.from("supplier_registration_opportunities")
        .insert({ ...base, source_id: o.sourceId, last_checked_at: o.lastCheckedAt })
        .select("*").single(),
    ) as any;
    return { opportunity: sroFromRow(row), created: true };
  }

  async upsertRegistrationRequirement(r: NewSupplierRegistrationRequirement) {
    const found = await this.sb.from("supplier_registration_requirements")
      .select("*").eq("opportunity_id", r.opportunityId).eq("name", r.name).maybeSingle();
    if (found.error) throw new Error(`Supabase: ${found.error.message}`);
    if (found.data) {
      const row = this.must(
        await this.sb.from("supplier_registration_requirements")
          .update({ requirement_type: r.requirementType, mandatory: r.mandatory, applies_to: r.appliesTo, notes: r.notes })
          .eq("id", (found.data as any).id).select("*").single(),
      ) as any;
      return srrFromRow(row);
    }
    const row = this.must(
      await this.sb.from("supplier_registration_requirements")
        .insert({
          opportunity_id: r.opportunityId, requirement_type: r.requirementType,
          name: r.name, mandatory: r.mandatory, applies_to: r.appliesTo, notes: r.notes,
        })
        .select("*").single(),
    ) as any;
    return srrFromRow(row);
  }

  async upsertRegistrationRelevance(r: NewSupplierRegistrationRelevance) {
    // FIX-1 pattern (same as tenders): human review status written only on insert.
    const found = await this.sb.from("supplier_registration_brand_relevance")
      .select("*").eq("opportunity_id", r.opportunityId).eq("brand_id", r.brandId).maybeSingle();
    if (found.error) throw new Error(`Supabase: ${found.error.message}`);
    if (found.data) {
      const row = this.must(
        await this.sb.from("supplier_registration_brand_relevance")
          .update({
            matched_categories: r.matchedCategories, relevance: r.relevance,
            explanation: r.explanation, updated_at: now(),
          })
          .eq("id", (found.data as any).id).select("*").single(),
      ) as any;
      return srbrFromRow(row);
    }
    const row = this.must(
      await this.sb.from("supplier_registration_brand_relevance")
        .insert({
          opportunity_id: r.opportunityId, brand_id: r.brandId,
          matched_categories: r.matchedCategories, relevance: r.relevance,
          explanation: r.explanation, status: r.status ?? "new",
        })
        .select("*").single(),
    ) as any;
    return srbrFromRow(row);
  }

  async setRegistrationRelevanceStatus(brandId: string, relevanceId: string, status: TenderRelevanceStatus) {
    this.must(
      await this.sb.from("supplier_registration_brand_relevance")
        .update({ status, updated_at: now() }).eq("id", relevanceId).eq("brand_id", brandId),
    );
  }

  async upsertSupplierDocument(d: NewSupplierDocument) {
    const found = await this.sb.from("supplier_document_library")
      .select("*").eq("brand_id", d.brandId).eq("category", d.category).eq("name", d.name).maybeSingle();
    if (found.error) throw new Error(`Supabase: ${found.error.message}`);
    if (found.data) {
      // verificationStatus is a human/verification state — preserved on update.
      const row = this.must(
        await this.sb.from("supplier_document_library")
          .update({
            storage_path: d.storagePath, issued_at: d.issuedAt, expires_at: d.expiresAt,
            uploaded_by: d.uploadedBy, updated_at: now(),
          })
          .eq("id", (found.data as any).id).select("*").single(),
      ) as any;
      return { document: sdlFromRow(row), created: false };
    }
    const row = this.must(
      await this.sb.from("supplier_document_library")
        .insert({
          brand_id: d.brandId, category: d.category, name: d.name, storage_path: d.storagePath,
          issued_at: d.issuedAt, expires_at: d.expiresAt,
          verification_status: d.verificationStatus ?? "uploaded", uploaded_by: d.uploadedBy,
        })
        .select("*").single(),
    ) as any;
    return { document: sdlFromRow(row), created: true };
  }

  async listSupplierDocuments(brandId: string, opts?: { expiringWithinDays?: number }) {
    let q = this.sb.from("supplier_document_library").select("*").eq("brand_id", brandId);
    if (opts?.expiringWithinDays !== undefined) {
      const cutoff = new Date(Date.now() + opts.expiringWithinDays * 86400000).toISOString().slice(0, 10);
      q = q.not("expires_at", "is", null).lte("expires_at", cutoff);
    }
    q = q.order("expires_at", { ascending: true, nullsFirst: false }).order("name", { ascending: true });
    const rows = this.must(await q) as any[];
    return rows.map(sdlFromRow);
  }

  async upsertRegistrationApplication(a: NewSupplierRegistrationApplication) {
    const found = await this.sb.from("supplier_registration_applications")
      .select("*").eq("brand_id", a.brandId).eq("opportunity_id", a.opportunityId).maybeSingle();
    if (found.error) throw new Error(`Supabase: ${found.error.message}`);
    if (found.data) {
      // Eligibility data refreshes; status + human_decision_at preserved.
      const row = this.must(
        await this.sb.from("supplier_registration_applications")
          .update({
            eligibility_status: a.eligibilityStatus,
            missing_requirements: a.missingRequirements,
            blocking_requirements: a.blockingRequirements,
            next_action: a.nextAction, updated_at: now(),
          })
          .eq("id", (found.data as any).id).select("*").single(),
      ) as any;
      return { application: sraFromRow(row), created: false };
    }
    const row = this.must(
      await this.sb.from("supplier_registration_applications")
        .insert({
          brand_id: a.brandId, opportunity_id: a.opportunityId,
          status: a.status ?? "researching", eligibility_status: a.eligibilityStatus,
          missing_requirements: a.missingRequirements,
          blocking_requirements: a.blockingRequirements,
          next_action: a.nextAction, human_decision_at: a.humanDecisionAt,
        })
        .select("*").single(),
    ) as any;
    return { application: sraFromRow(row), created: true };
  }

  async setApplicationStatus(brandId: string, applicationId: string, status: RegistrationApplicationStatus) {
    const existing = this.must(
      await this.sb.from("supplier_registration_applications")
        .select("*").eq("id", applicationId).eq("brand_id", brandId).single(),
    ) as any;
    this.must(
      await this.sb.from("supplier_registration_applications")
        .update({ status, human_decision_at: now(), updated_at: now() }).eq("id", applicationId),
    );
    this.must(
      await this.sb.from("supplier_registration_events").insert({
        application_id: applicationId, brand_id: brandId,
        field: "status", old_value: existing.status, new_value: status,
      }).select("id").single(),
    );
  }

  async listRegistrationOpportunities(q: RegistrationListQuery) {
    const joinRelevance = !!(q.brandId || q.relevanceStatus || q.minRelevance);
    let query = this.sb.from("supplier_registration_opportunities")
      .select("*, supplier_registration_brand_relevance(*)", { count: "exact" });
    if (joinRelevance) {
      query = this.sb.from("supplier_registration_opportunities")
        .select("*, supplier_registration_brand_relevance!inner(*)", { count: "exact" });
    }
    if (q.brandId) {
      query = query.eq("supplier_registration_brand_relevance.brand_id", q.brandId);
      // Same fix as listTenders above: a relevance row is kept for every
      // opportunity ever checked against a brand's profile, including
      // non-matches, so without this a brand's list silently included every
      // opportunity it was ever checked against regardless of match.
      query = query.not("supplier_registration_brand_relevance.relevance", "is", null);
    }
    if (q.relevanceStatus) query = query.eq("supplier_registration_brand_relevance.status", q.relevanceStatus);
    if (q.minRelevance) query = query.in("supplier_registration_brand_relevance.relevance",
      q.minRelevance === "high" ? ["high"] : q.minRelevance === "medium" ? ["high", "medium"] : ["high", "medium", "low"]);
    if (q.region) query = query.eq("region", q.region);
    if (q.countryCode) query = query.eq("country_code", q.countryCode);
    if (q.eligibilityClass) query = query.eq("eligibility_class", q.eligibilityClass);
    if (q.registrationModel) query = query.eq("registration_model", q.registrationModel);
    if (q.closingBefore) query = query.not("closes_at", "is", null).lte("closes_at", q.closingBefore);
    const limit = Math.min(q.limit ?? 50, 500);
    const offset = q.offset ?? 0;
    query = query.order("closes_at", { ascending: true, nullsFirst: false })
      .order("institution", { ascending: true })
      .range(offset, offset + limit - 1);
    const res = await query;
    if (res.error) throw new Error(`Supabase: ${res.error.message}`);
    const rows = (res.data ?? []) as any[];
    const items = rows.map((r) => {
      const relRows = (r.supplier_registration_brand_relevance ?? []) as any[];
      const rel = q.brandId ? relRows.find((x) => x.brand_id === q.brandId) ?? relRows[0] : relRows[0];
      const { supplier_registration_brand_relevance: _drop, ...oRow } = r;
      return { ...sroFromRow(oRow), relevance: rel ? srbrFromRow(rel) : null };
    });
    return { items, total: res.count ?? items.length };
  }

  async getRegistrationRequirements(opportunityId: string) {
    const rows = this.must(
      await this.sb.from("supplier_registration_requirements").select("*")
        .eq("opportunity_id", opportunityId)
        .order("mandatory", { ascending: false }).order("name", { ascending: true }),
    ) as any[];
    return rows.map(srrFromRow);
  }

  async upsertDocumentCoverage(cv: Omit<DocumentCoverage, "createdAt" | "updatedAt">) {
    const row = this.must(
      await this.sb.from("application_document_coverage")
        .upsert({
          application_id: cv.applicationId, requirement_id: cv.requirementId,
          document_id: cv.documentId, brand_id: cv.brandId, coverage: cv.coverage,
          updated_at: now(),
        }, { onConflict: "application_id,requirement_id" })
        .select("*").single(),
    ) as any;
    return coverageFromRow(row);
  }

  async listDocumentCoverage(applicationId: string) {
    const rows = this.must(
      await this.sb.from("application_document_coverage").select("*").eq("application_id", applicationId),
    ) as any[];
    return rows.map(coverageFromRow);
  }

  async listRegistrationEvents(opts: { opportunityId?: string; applicationId?: string; brandId?: string; limit?: number }) {
    let query = this.sb.from("supplier_registration_events").select("*");
    if (opts.opportunityId) query = query.eq("opportunity_id", opts.opportunityId);
    if (opts.applicationId) query = query.eq("application_id", opts.applicationId);
    if (opts.brandId) query = query.or(`brand_id.eq.${opts.brandId},brand_id.is.null`);
    query = query.order("created_at", { ascending: false }).limit(opts.limit ?? 100);
    const rows = this.must(await query) as any[];
    return rows.map(sreFromRow);
  }

  // ── Stage 3a: award & buyer intelligence ──────────────────────────────

  async upsertContractAward(a: NewContractAward) {
    const found = await this.sb.from("contract_awards").select("*")
      .eq("portal", a.portal).eq("identity_key", a.identityKey).maybeSingle();
    if (found.error) throw new Error(`Supabase: ${found.error.message}`);
    const base = {
      portal_award_id: a.portalAwardId, notice_ref: a.noticeRef, tender_id: a.tenderId,
      title: a.title, institution: a.institution, country_code: a.countryCode,
      total_value: a.totalValue, currency: a.currency, published_at: a.publishedAt,
      raw: a.raw,
    };
    if (found.data) {
      const row = this.must(await this.sb.from("contract_awards")
        .update({ ...base, last_seen_at: new Date().toISOString() })
        .eq("id", (found.data as any).id).select("*").single());
      return { award: awardFromRow(row), created: false };
    }
    const row = this.must(await this.sb.from("contract_awards")
      .insert({ ...base, portal: a.portal, identity_key: a.identityKey, source_id: a.sourceId })
      .select("*").single());
    return { award: awardFromRow(row), created: true };
  }

  async listContractAwards(opts?: { tenderId?: string; limit?: number; offset?: number }) {
    let query = this.sb.from("contract_awards").select("*");
    if (opts?.tenderId) query = query.eq("tender_id", opts.tenderId);
    query = query.order("published_at", { ascending: false, nullsFirst: false })
      .range(opts?.offset ?? 0, (opts?.offset ?? 0) + (opts?.limit ?? 100) - 1);
    const rows = this.must(await query) as any[];
    return rows.map(awardFromRow);
  }

  async upsertAwardLot(l: NewAwardLot) {
    const found = await this.sb.from("award_lots").select("*")
      .eq("award_id", l.awardId).eq("lot_key", l.lotKey).maybeSingle();
    if (found.error) throw new Error(`Supabase: ${found.error.message}`);
    const base = {
      lot_number: l.lotNumber, title: l.title, scope: l.scope,
      winner_name_raw: l.winnerNameRaw, lot_value: l.lotValue, currency: l.currency,
      contract_duration: l.contractDuration, awarded_at: l.awardedAt, source_id: l.sourceId,
    };
    if (found.data) {
      // Winner resolution is never undone by ingestion.
      const row = this.must(await this.sb.from("award_lots")
        .update(base).eq("id", (found.data as any).id).select("*").single());
      return { lot: lotFromRow(row), created: false };
    }
    const row = this.must(await this.sb.from("award_lots")
      .insert({
        ...base, award_id: l.awardId, lot_key: l.lotKey, winner_company_id: l.winnerCompanyId,
        winner_resolved_at: l.winnerCompanyId ? new Date().toISOString() : null,
      })
      .select("*").single());
    return { lot: lotFromRow(row), created: true };
  }

  async listAwardLots(opts?: { awardId?: string; unresolvedOnly?: boolean; winnerCompanyId?: string; limit?: number }) {
    let query = this.sb.from("award_lots").select("*");
    if (opts?.awardId) query = query.eq("award_id", opts.awardId);
    if (opts?.winnerCompanyId) query = query.eq("winner_company_id", opts.winnerCompanyId);
    if (opts?.unresolvedOnly) query = query.is("winner_company_id", null);
    query = query.order("created_at", { ascending: false }).limit(opts?.limit ?? 200);
    const rows = this.must(await query) as any[];
    return rows.map(lotFromRow);
  }

  async resolveAwardWinner(lotId: string, companyId: string | null) {
    this.must(await this.sb.from("award_lots")
      .update({
        winner_company_id: companyId,
        winner_resolved_at: companyId ? new Date().toISOString() : null,
      }).eq("id", lotId).select("id"));
  }

  async upsertCompanyRole(r: { companyId: string; role: CompanyRole; sourceId: string }) {
    const row = this.must(await this.sb.from("company_roles")
      .upsert({ company_id: r.companyId, role: r.role, source_id: r.sourceId },
        { onConflict: "company_id,role,source_id" })
      .select("*").single());
    return roleFromRow(row);
  }

  async listCompanyRoles(companyId: string) {
    const rows = this.must(await this.sb.from("company_roles").select("*")
      .eq("company_id", companyId).order("created_at", { ascending: false })) as any[];
    return rows.map(roleFromRow);
  }

  async listProductCategories(activeOnly = true) {
    let query = this.sb.from("product_categories").select("*").order("slug");
    if (activeOnly) query = query.eq("active", true);
    const rows = this.must(await query) as any[];
    return rows.map(categoryFromRow);
  }

  async upsertProductRequirement(r: NewProductRequirement) {
    const found = await this.sb.from("product_requirements").select("*")
      .eq("identity_key", r.identityKey).maybeSingle();
    if (found.error) throw new Error(`Supabase: ${found.error.message}`);
    const base = {
      description: r.description, specifications: r.specifications, quantity: r.quantity,
      unit: r.unit, target_price: r.targetPrice, currency: r.currency,
      target_delivery_date: r.targetDeliveryDate, demand_class: r.demandClass,
      source_id: r.sourceId, award_lot_id: r.awardLotId,
    };
    if (found.data) {
      const row = this.must(await this.sb.from("product_requirements")
        .update(base).eq("id", (found.data as any).id).select("*").single());
      return { requirement: requirementFromRow(row), created: false };
    }
    const row = this.must(await this.sb.from("product_requirements")
      .insert({ ...base, identity_key: r.identityKey, buyer_company_id: r.buyerCompanyId, category_slug: r.categorySlug })
      .select("*").single());
    return { requirement: requirementFromRow(row), created: true };
  }

  async listProductRequirements(opts?: { buyerCompanyId?: string; awardLotId?: string; demandClass?: DemandClass; limit?: number; offset?: number }) {
    let query = this.sb.from("product_requirements").select("*");
    if (opts?.buyerCompanyId) query = query.eq("buyer_company_id", opts.buyerCompanyId);
    if (opts?.awardLotId) query = query.eq("award_lot_id", opts.awardLotId);
    if (opts?.demandClass) query = query.eq("demand_class", opts.demandClass);
    query = query.order("created_at", { ascending: false })
      .range(opts?.offset ?? 0, (opts?.offset ?? 0) + (opts?.limit ?? 200) - 1);
    const rows = this.must(await query) as any[];
    return rows.map(requirementFromRow);
  }

  async setContactAuthority(brandId: string, contactId: string, a: {
    publishedTitle: string | null; authorityClass: BuyerAuthorityClass;
    authorityConfidence: ConfidenceLevel | null; authoritySourceId: string; authorityClassifiedAt: string;
  }) {
    // DB CHECKs enforce: classification needs source + timestamp; decision_maker needs title.
    this.must(await this.sb.from("contacts").update({
      published_title: a.publishedTitle, authority_class: a.authorityClass,
      authority_confidence: a.authorityConfidence, authority_source_id: a.authoritySourceId,
      authority_classified_at: a.authorityClassifiedAt,
    }).eq("id", contactId).eq("brand_id", brandId).select("id"));
  }

  async verifyContactAuthority(brandId: string, contactId: string, verifiedAt: string) {
    this.must(await this.sb.from("contacts")
      .update({ authority_verified_at: verifiedAt })
      .eq("id", contactId).eq("brand_id", brandId).select("id"));
  }

  async enqueueResearchTask(t: { kind: "award_buyer_research"; companyId: string | null; awardLotId: string; payload?: Record<string, unknown> }) {
    const found = await this.sb.from("research_tasks").select("*")
      .eq("kind", t.kind).eq("award_lot_id", t.awardLotId).maybeSingle();
    if (found.error) throw new Error(`Supabase: ${found.error.message}`);
    if (found.data) return { task: taskFromRow(found.data), created: false };
    const row = this.must(await this.sb.from("research_tasks")
      .insert({ kind: t.kind, company_id: t.companyId, award_lot_id: t.awardLotId, payload: t.payload ?? {} })
      .select("*").single());
    return { task: taskFromRow(row), created: true };
  }

  async listResearchTasks(opts?: { status?: ResearchTaskStatus; kind?: string; limit?: number }) {
    let query = this.sb.from("research_tasks").select("*");
    if (opts?.status) query = query.eq("status", opts.status);
    if (opts?.kind) query = query.eq("kind", opts.kind);
    query = query.order("created_at", { ascending: false }).limit(opts?.limit ?? 100);
    const rows = this.must(await query) as any[];
    return rows.map(taskFromRow);
  }

  async updateResearchTask(id: string, patch: Partial<Pick<ResearchTask, "status" | "attempts" | "lastError" | "payload" | "companyId">>) {
    const update: Record<string, unknown> = {};
    if (patch.status !== undefined) update.status = patch.status;
    if (patch.attempts !== undefined) update.attempts = patch.attempts;
    if (patch.lastError !== undefined) update.last_error = patch.lastError;
    if (patch.payload !== undefined) update.payload = patch.payload;
    if (patch.companyId !== undefined) update.company_id = patch.companyId;
    this.must(await this.sb.from("research_tasks").update(update).eq("id", id).select("id"));
  }

  // ── Stage 3b: commercial opportunity pipeline ──────────────────────────

  async createOpportunity(o: NewCommercialOpportunity) {
    const row = this.must(await this.sb.from("commercial_opportunities").insert({
      brand_id: o.brandId, buyer_company_id: o.buyerCompanyId,
      requirement_id: o.requirementId, award_lot_id: o.awardLotId,
      registration_opportunity_id: o.registrationOpportunityId,
      primary_contact_id: o.primaryContactId, origin: o.origin, stage: o.stage,
      demand_class: o.demandClass, estimated_value: o.estimatedValue,
      currency: o.currency, value_basis: o.valueBasis,
      estimated_quantity: o.estimatedQuantity,
      target_delivery_date: o.targetDeliveryDate,
      commercial_fit: o.commercialFit ?? null, confidence: o.confidence ?? null,
      score_explanation: o.scoreExplanation ?? {}, next_action: o.nextAction,
      owner_user_id: o.ownerUserId, human_decision_at: o.humanDecisionAt ?? null,
    }).select("*").single());
    return opportunityFromRow(row);
  }

  async findOpportunityByRequirement(brandId: string, requirementId: string) {
    const { data, error } = await this.sb.from("commercial_opportunities").select("*")
      .eq("brand_id", brandId).eq("requirement_id", requirementId).maybeSingle();
    if (error) throw new Error(`Supabase: ${error.message}`);
    return data ? opportunityFromRow(data) : null;
  }

  async getOpportunity(brandId: string, id: string) {
    const { data, error } = await this.sb.from("commercial_opportunities").select("*")
      .eq("brand_id", brandId).eq("id", id).maybeSingle();
    if (error) throw new Error(`Supabase: ${error.message}`);
    return data ? opportunityFromRow(data) : null;
  }

  async listOpportunities(brandId: string, opts?: { stage?: OpportunityStage; origin?: OpportunityOrigin; buyerCompanyId?: string; limit?: number; offset?: number }) {
    let query = this.sb.from("commercial_opportunities").select("*", { count: "exact" })
      .eq("brand_id", brandId);
    if (opts?.stage) query = query.eq("stage", opts.stage);
    if (opts?.origin) query = query.eq("origin", opts.origin);
    if (opts?.buyerCompanyId) query = query.eq("buyer_company_id", opts.buyerCompanyId);
    query = query.order("created_at", { ascending: false })
      .range(opts?.offset ?? 0, (opts?.offset ?? 0) + (opts?.limit ?? 100) - 1);
    const { data, count, error } = await query;
    if (error) throw new Error(`Supabase: ${error.message}`);
    return { items: (data ?? []).map(opportunityFromRow), total: count ?? 0 };
  }

  async updateOpportunity(brandId: string, id: string, patch: OpportunityPatch) {
    const update: Record<string, unknown> = { updated_at: new Date().toISOString() };
    if (patch.stage !== undefined) update.stage = patch.stage;
    if (patch.demandClass !== undefined) update.demand_class = patch.demandClass;
    if (patch.estimatedValue !== undefined) update.estimated_value = patch.estimatedValue;
    if (patch.currency !== undefined) update.currency = patch.currency;
    if (patch.valueBasis !== undefined) update.value_basis = patch.valueBasis;
    if (patch.estimatedQuantity !== undefined) update.estimated_quantity = patch.estimatedQuantity;
    if (patch.targetDeliveryDate !== undefined) update.target_delivery_date = patch.targetDeliveryDate;
    if (patch.commercialFit !== undefined) update.commercial_fit = patch.commercialFit;
    if (patch.confidence !== undefined) update.confidence = patch.confidence;
    if (patch.scoreExplanation !== undefined) update.score_explanation = patch.scoreExplanation;
    if (patch.nextAction !== undefined) update.next_action = patch.nextAction;
    if (patch.ownerUserId !== undefined) update.owner_user_id = patch.ownerUserId;
    if (patch.primaryContactId !== undefined) update.primary_contact_id = patch.primaryContactId;
    if (patch.humanDecisionAt !== undefined) update.human_decision_at = patch.humanDecisionAt;
    const { data, error } = await this.sb.from("commercial_opportunities")
      .update(update).eq("brand_id", brandId).eq("id", id).select("*");
    if (error) throw new Error(`Supabase: ${error.message}`);
    return data?.[0] ? opportunityFromRow(data[0]) : null;
  }

  async recordOpportunityEvent(e: { opportunityId: string; brandId: string; field: string; oldValue: string | null; newValue: string | null; actorId?: string | null }) {
    this.must(await this.sb.from("opportunity_events").insert({
      opportunity_id: e.opportunityId, brand_id: e.brandId, field: e.field,
      old_value: e.oldValue, new_value: e.newValue, actor_id: e.actorId ?? null,
    }).select("id"));
  }

  async listOpportunityEvents(brandId: string, opportunityId: string) {
    const rows = this.must(await this.sb.from("opportunity_events").select("*")
      .eq("brand_id", brandId).eq("opportunity_id", opportunityId)
      .order("created_at", { ascending: true }));
    return rows.map(eventFromRow);
  }

  async createRfq(r: NewRfq) {
    const row = this.must(await this.sb.from("rfqs").insert({
      opportunity_id: r.opportunityId, brand_id: r.brandId,
      received_at: r.receivedAt ?? new Date().toISOString(), reference: r.reference,
      specifications: r.specifications ?? {}, quantities: r.quantities ?? {},
      target_price: r.targetPrice, currency: r.currency,
      response_deadline: r.responseDeadline, source_id: r.sourceId,
      status: r.status ?? "received",
    }).select("*").single());
    return rfqFromRow(row);
  }

  async listRfqs(brandId: string, opportunityId: string) {
    const rows = this.must(await this.sb.from("rfqs").select("*")
      .eq("brand_id", brandId).eq("opportunity_id", opportunityId)
      .order("received_at", { ascending: false }));
    return rows.map(rfqFromRow);
  }

  async updateRfqStatus(brandId: string, id: string, status: RfqStatus) {
    this.must(await this.sb.from("rfqs")
      .update({ status, updated_at: new Date().toISOString() })
      .eq("brand_id", brandId).eq("id", id).select("id"));
  }

  async createQuotation(qt: NewQuotation) {
    const row = this.must(await this.sb.from("quotations").insert({
      opportunity_id: qt.opportunityId, rfq_id: qt.rfqId, brand_id: qt.brandId,
      items: qt.items ?? {}, total_amount: qt.totalAmount, currency: qt.currency,
      status: qt.status ?? "draft", submitted_at: qt.submittedAt ?? null, notes: qt.notes,
    }).select("*").single());
    return quotationFromRow(row);
  }

  async listQuotations(brandId: string, opportunityId: string) {
    const rows = this.must(await this.sb.from("quotations").select("*")
      .eq("brand_id", brandId).eq("opportunity_id", opportunityId)
      .order("created_at", { ascending: false }));
    return rows.map(quotationFromRow);
  }

  async updateQuotation(brandId: string, id: string, patch: QuotationPatch) {
    const update: Record<string, unknown> = { updated_at: new Date().toISOString() };
    if (patch.items !== undefined) update.items = patch.items;
    if (patch.totalAmount !== undefined) update.total_amount = patch.totalAmount;
    if (patch.currency !== undefined) update.currency = patch.currency;
    if (patch.rfqId !== undefined) update.rfq_id = patch.rfqId;
    if (patch.notes !== undefined) update.notes = patch.notes;
    const { data, error } = await this.sb.from("quotations")
      .update(update).eq("brand_id", brandId).eq("id", id).select("*");
    if (error) throw new Error(`Supabase: ${error.message}`);
    return data?.[0] ? quotationFromRow(data[0]) : null;
  }

  async updateQuotationStatus(brandId: string, id: string, status: QuotationStatus, submittedAt?: string | null) {
    const update: Record<string, unknown> = { status, updated_at: new Date().toISOString() };
    if (submittedAt !== undefined) update.submitted_at = submittedAt;
    this.must(await this.sb.from("quotations")
      .update(update).eq("brand_id", brandId).eq("id", id).select("id"));
  }

  async createOrder(o: NewOrder) {
    const row = this.must(await this.sb.from("orders").insert({
      brand_id: o.brandId, opportunity_id: o.opportunityId,
      value: o.value, currency: o.currency, notes: o.notes,
      closed_at: o.closedAt ?? new Date().toISOString(),
    }).select("*").single());
    return orderFromRow(row);
  }

  async getOrderByOpportunity(brandId: string, opportunityId: string) {
    const { data } = await this.sb.from("orders").select("*")
      .eq("brand_id", brandId).eq("opportunity_id", opportunityId).maybeSingle();
    return data ? orderFromRow(data) : null;
  }

  async sumOrderValueByBrand(brandId: string) {
    const rows = this.must(await this.sb.from("orders").select("currency, value").eq("brand_id", brandId));
    const byCurrency = new Map<string, number>();
    for (const r of rows as { currency: string; value: number }[]) {
      byCurrency.set(r.currency, (byCurrency.get(r.currency) ?? 0) + r.value);
    }
    return [...byCurrency.entries()].map(([currency, total]) => ({ currency, total }));
  }

  // ── Stage 3d: manufacturer capabilities & supplier matching ────────────

  async upsertManufacturerCapability(c: NewManufacturerCapability) {
    const found = await this.sb.from("manufacturer_capabilities").select("*")
      .eq("company_id", c.companyId).eq("category_slug", c.categorySlug)
      .eq("source_id", c.sourceId).maybeSingle();
    if (found.error) throw new Error(`Supabase: ${found.error.message}`);
    if (found.data) {
      // Merge: new evidence enriches the record, never wipes prior attributes.
      const merged = {
        ...(((found.data as any).attributes as ManufacturerAttributes) ?? {}),
        ...(c.attributes ?? {}),
      };
      const row = this.must(await this.sb.from("manufacturer_capabilities")
        .update({ attributes: merged, updated_at: new Date().toISOString() })
        .eq("id", (found.data as any).id).select("*").single());
      return { capability: capabilityFromRow(row), created: false };
    }
    const row = this.must(await this.sb.from("manufacturer_capabilities").insert({
      company_id: c.companyId, category_slug: c.categorySlug,
      attributes: c.attributes ?? {}, source_id: c.sourceId,
    }).select("*").single());
    return { capability: capabilityFromRow(row), created: true };
  }

  async listManufacturerCapabilities(opts?: { companyId?: string; categorySlug?: string; limit?: number }) {
    let query = this.sb.from("manufacturer_capabilities").select("*");
    if (opts?.companyId) query = query.eq("company_id", opts.companyId);
    if (opts?.categorySlug) query = query.eq("category_slug", opts.categorySlug);
    query = query.order("created_at", { ascending: false }).limit(opts?.limit ?? 500);
    const rows = this.must(await query) as any[];
    return rows.map(capabilityFromRow);
  }

  async upsertSupplierMatch(m: NewSupplierMatch) {
    const found = await this.sb.from("supplier_matches").select("*")
      .eq("requirement_id", m.requirementId)
      .eq("manufacturer_company_id", m.manufacturerCompanyId)
      .eq("brand_id", m.brandId).maybeSingle();
    if (found.error) throw new Error(`Supabase: ${found.error.message}`);
    if (found.data) {
      // Re-score refreshes match data only — the human review status survives.
      const row = this.must(await this.sb.from("supplier_matches").update({
        match_score: m.matchScore, match_explanation: m.matchExplanation ?? {},
        price_position: m.pricePosition, quality_notes: m.qualityNotes,
        compliance_notes: m.complianceNotes, delivery_notes: m.deliveryNotes,
        updated_at: new Date().toISOString(),
      }).eq("id", (found.data as any).id).select("*").single());
      return { match: matchFromRow(row), created: false };
    }
    const row = this.must(await this.sb.from("supplier_matches").insert({
      requirement_id: m.requirementId, manufacturer_company_id: m.manufacturerCompanyId,
      brand_id: m.brandId, match_score: m.matchScore,
      match_explanation: m.matchExplanation ?? {}, price_position: m.pricePosition,
      quality_notes: m.qualityNotes, compliance_notes: m.complianceNotes,
      delivery_notes: m.deliveryNotes, status: m.status ?? "new",
    }).select("*").single());
    return { match: matchFromRow(row), created: true };
  }

  async listSupplierMatches(brandId: string, opts?: { requirementId?: string; status?: SupplierMatchStatus; limit?: number; offset?: number }) {
    let query = this.sb.from("supplier_matches").select("*", { count: "exact" })
      .eq("brand_id", brandId);
    if (opts?.requirementId) query = query.eq("requirement_id", opts.requirementId);
    if (opts?.status) query = query.eq("status", opts.status);
    query = query.order("match_score", { ascending: false, nullsFirst: false })
      .order("created_at", { ascending: false })
      .range(opts?.offset ?? 0, (opts?.offset ?? 0) + (opts?.limit ?? 200) - 1);
    const { data, count, error } = await query;
    if (error) throw new Error(`Supabase: ${error.message}`);
    return { items: (data ?? []).map(matchFromRow), total: count ?? 0 };
  }

  async setSupplierMatchStatus(brandId: string, matchId: string, status: SupplierMatchStatus) {
    this.must(await this.sb.from("supplier_matches")
      .update({ status, updated_at: new Date().toISOString() })
      .eq("brand_id", brandId).eq("id", matchId).select("id"));
  }

  // ── Email infrastructure (0013) — implementations in email-supabase.ts ──
  declare listMailboxes: Repository["listMailboxes"];
  declare getMailbox: Repository["getMailbox"];
  declare createMailbox: Repository["createMailbox"];
  declare updateMailbox: Repository["updateMailbox"];
  declare deleteMailbox: Repository["deleteMailbox"];
  declare setMailboxSecrets: Repository["setMailboxSecrets"];
  declare getMailboxSecrets: Repository["getMailboxSecrets"];
  declare listDomains: Repository["listDomains"];
  declare upsertDomain: Repository["upsertDomain"];
  declare updateDomain: Repository["updateDomain"];
  declare createCampaign: Repository["createCampaign"];
  declare getCampaign: Repository["getCampaign"];
  declare listCampaigns: Repository["listCampaigns"];
  declare updateCampaign: Repository["updateCampaign"];
  declare getCampaignHealthStats: Repository["getCampaignHealthStats"];
  declare setSequenceSteps: Repository["setSequenceSteps"];
  declare listSequenceSteps: Repository["listSequenceSteps"];
  declare addCampaignRecipients: Repository["addCampaignRecipients"];
  declare listCampaignRecipients: Repository["listCampaignRecipients"];
  declare listDueRecipients: Repository["listDueRecipients"];
  declare getRecipient: Repository["getRecipient"];
  declare getRecipientByToken: Repository["getRecipientByToken"];
  declare updateRecipient: Repository["updateRecipient"];
  declare isSuppressed: Repository["isSuppressed"];
  declare addSuppression: Repository["addSuppression"];
  declare listSuppressions: Repository["listSuppressions"];
  declare removeSuppression: Repository["removeSuppression"];
  declare createConversation: Repository["createConversation"];
  declare getConversation: Repository["getConversation"];
  declare createThread: Repository["createThread"];
  declare getThread: Repository["getThread"];
  declare updateThread: Repository["updateThread"];
  declare listThreads: Repository["listThreads"];
  declare countUnreadThreads: Repository["countUnreadThreads"];
  declare getLatestMessages: Repository["getLatestMessages"];
  declare createMessage: Repository["createMessage"];
  declare listMessages: Repository["listMessages"];
  declare getMessage: Repository["getMessage"];
  declare getMessageByRfc: Repository["getMessageByRfc"];
  declare setMessageAi: Repository["setMessageAi"];
  declare updateMessageBodyText: Repository["updateMessageBodyText"];
  declare addThreadNote: Repository["addThreadNote"];
  declare listThreadNotes: Repository["listThreadNotes"];
  declare createAttachment: Repository["createAttachment"];
  declare listAttachments: Repository["listAttachments"];
  declare getAttachmentData: Repository["getAttachmentData"];
  declare addEvent: Repository["addEvent"];
  declare countEvents: Repository["countEvents"];
  declare countMailboxEvents: Repository["countMailboxEvents"];
  declare getEmailStats: Repository["getEmailStats"];
  declare logWebhookEvent: Repository["logWebhookEvent"];
  declare markWebhookProcessed: Repository["markWebhookProcessed"];
  declare getSyncCursor: Repository["getSyncCursor"];
  declare setSyncCursor: Repository["setSyncCursor"];
  declare getContactEmail: Repository["getContactEmail"];
  declare getContactBrief: Repository["getContactBrief"];
}

Object.assign(SupabaseRepository.prototype, emailSupabaseMethods);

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


function sroFromRow(r: any): SupplierRegistrationOpportunity {
  return {
    id: r.id, countryCode: r.country_code, region: r.region ?? null, jurisdiction: r.jurisdiction ?? null,
    institution: r.institution, portalName: r.portal_name ?? null,
    registrationUrl: r.registration_url ?? null, instructionsUrl: r.instructions_url ?? null,
    supplierCategory: r.supplier_category ?? "",
    commodityCodes: r.commodity_codes ?? [],
    eligibilityClass: r.eligibility_class,
    acceptedSupplierCountries: r.accepted_supplier_countries ?? null,
    localIncorporationRequired: r.local_incorporation_required ?? null,
    localRepresentativeRequired: r.local_representative_required ?? null,
    localTaxRegistrationRequired: r.local_tax_registration_required ?? null,
    internationalBankAccepted: r.international_bank_accepted ?? null,
    localLanguageRequired: r.local_language_required ?? null,
    requiredCertifications: r.required_certifications ?? [],
    registrationFeeAmount: r.registration_fee_amount ?? null,
    registrationFeeCurrency: r.registration_fee_currency ?? null,
    registrationDuration: r.registration_duration ?? null,
    renewalNotes: r.renewal_notes ?? null,
    registrationModel: r.registration_model,
    opensAt: r.opens_at ?? null, closesAt: r.closes_at ?? null,
    sourceId: r.source_id ?? null,
    verificationStatus: r.verification_status,
    lastCheckedAt: r.last_checked_at ?? null,
    createdAt: r.created_at, updatedAt: r.updated_at,
  };
}

function srrFromRow(r: any): SupplierRegistrationRequirement {
  return {
    id: r.id, opportunityId: r.opportunity_id, requirementType: r.requirement_type,
    name: r.name, mandatory: !!r.mandatory, appliesTo: r.applies_to ?? [],
    notes: r.notes ?? null, createdAt: r.created_at,
  };
}

function srbrFromRow(r: any): SupplierRegistrationBrandRelevance {
  return {
    id: r.id, opportunityId: r.opportunity_id, brandId: r.brand_id,
    matchedCategories: r.matched_categories ?? [],
    relevance: r.relevance ?? null, explanation: r.explanation ?? null,
    status: r.status, createdAt: r.created_at, updatedAt: r.updated_at,
  };
}

function sdlFromRow(r: any): SupplierDocument {
  return {
    id: r.id, brandId: r.brand_id, category: r.category, name: r.name,
    storagePath: r.storage_path, issuedAt: r.issued_at ?? null, expiresAt: r.expires_at ?? null,
    verificationStatus: r.verification_status, uploadedBy: r.uploaded_by ?? null,
    createdAt: r.created_at, updatedAt: r.updated_at,
  };
}

function sraFromRow(r: any): SupplierRegistrationApplication {
  return {
    id: r.id, brandId: r.brand_id, opportunityId: r.opportunity_id,
    status: r.status, eligibilityStatus: r.eligibility_status ?? null,
    missingRequirements: r.missing_requirements ?? [],
    blockingRequirements: r.blocking_requirements ?? [],
    nextAction: r.next_action ?? null, humanDecisionAt: r.human_decision_at ?? null,
    createdAt: r.created_at, updatedAt: r.updated_at,
  };
}

function coverageFromRow(r: any): DocumentCoverage {
  return {
    applicationId: r.application_id, requirementId: r.requirement_id,
    documentId: r.document_id ?? null, brandId: r.brand_id, coverage: r.coverage,
    createdAt: r.created_at, updatedAt: r.updated_at,
  };
}

function sreFromRow(r: any): SupplierRegistrationEvent {
  return {
    id: r.id, opportunityId: r.opportunity_id ?? null, applicationId: r.application_id ?? null,
    brandId: r.brand_id ?? null, field: r.field, oldValue: r.old_value ?? null,
    newValue: r.new_value ?? null, createdAt: r.created_at,
  };
}

function awardFromRow(r: any): ContractAward {
  return {
    id: r.id, portal: r.portal, identityKey: r.identity_key,
    portalAwardId: r.portal_award_id ?? null, noticeRef: r.notice_ref ?? null,
    tenderId: r.tender_id ?? null, title: r.title, institution: r.institution,
    countryCode: r.country_code ?? null, totalValue: r.total_value ?? null,
    currency: r.currency ?? null, publishedAt: r.published_at ?? null,
    sourceId: r.source_id, raw: (r.raw as Record<string, unknown>) ?? {},
    firstSeenAt: r.first_seen_at, lastSeenAt: r.last_seen_at,
    createdAt: r.created_at, updatedAt: r.updated_at,
  };
}

function lotFromRow(r: any): AwardLot {
  return {
    id: r.id, awardId: r.award_id, lotKey: r.lot_key, lotNumber: r.lot_number ?? null,
    title: r.title ?? null, scope: r.scope ?? null,
    winnerCompanyId: r.winner_company_id ?? null, winnerNameRaw: r.winner_name_raw ?? null,
    winnerResolvedAt: r.winner_resolved_at ?? null,
    lotValue: r.lot_value ?? null, currency: r.currency ?? null,
    contractDuration: r.contract_duration ?? null, awardedAt: r.awarded_at ?? null,
    sourceId: r.source_id ?? null, createdAt: r.created_at, updatedAt: r.updated_at,
  };
}

function roleFromRow(r: any): CompanyRoleRecord {
  return { id: r.id, companyId: r.company_id, role: r.role, sourceId: r.source_id, createdAt: r.created_at };
}

function categoryFromRow(r: any): ProductCategory {
  return {
    slug: r.slug, label: r.label,
    brandRelevance: (r.brand_relevance as Record<string, string[]>) ?? {},
    active: !!r.active, createdAt: r.created_at,
  };
}

function requirementFromRow(r: any): ProductRequirement {
  return {
    id: r.id, identityKey: r.identity_key, buyerCompanyId: r.buyer_company_id,
    awardLotId: r.award_lot_id ?? null, categorySlug: r.category_slug,
    description: r.description,
    specifications: (r.specifications as Record<string, unknown>) ?? {},
    quantity: r.quantity ?? null, unit: r.unit ?? null,
    targetPrice: r.target_price ?? null, currency: r.currency ?? null,
    targetDeliveryDate: r.target_delivery_date ?? null,
    demandClass: r.demand_class, sourceId: r.source_id,
    createdAt: r.created_at, updatedAt: r.updated_at,
  };
}

function taskFromRow(r: any): ResearchTask {
  return {
    id: r.id, kind: r.kind, companyId: r.companyId ?? r.company_id ?? null,
    awardLotId: r.awardLotId ?? r.award_lot_id ?? null,
    status: r.status, payload: (r.payload as Record<string, unknown>) ?? {},
    attempts: r.attempts, lastError: r.last_error ?? null,
    createdAt: r.created_at, updatedAt: r.updated_at,
  };
}

function opportunityFromRow(r: any): CommercialOpportunity {
  return {
    id: r.id, brandId: r.brand_id, buyerCompanyId: r.buyer_company_id,
    requirementId: r.requirement_id ?? null, awardLotId: r.award_lot_id ?? null,
    registrationOpportunityId: r.registration_opportunity_id ?? null,
    primaryContactId: r.primary_contact_id ?? null,
    origin: r.origin, stage: r.stage, demandClass: r.demand_class,
    estimatedValue: r.estimated_value ?? null, currency: r.currency ?? null,
    valueBasis: r.value_basis ?? null, estimatedQuantity: r.estimated_quantity ?? null,
    targetDeliveryDate: r.target_delivery_date ?? null,
    commercialFit: r.commercial_fit ?? null, confidence: r.confidence ?? null,
    scoreExplanation: (r.score_explanation as Record<string, unknown>) ?? {},
    nextAction: r.next_action ?? null, ownerUserId: r.owner_user_id ?? null,
    humanDecisionAt: r.human_decision_at ?? null,
    createdAt: r.created_at, updatedAt: r.updated_at,
  };
}

function eventFromRow(r: any): OpportunityEvent {
  return {
    id: r.id, opportunityId: r.opportunity_id, brandId: r.brand_id,
    field: r.field, oldValue: r.old_value ?? null, newValue: r.new_value ?? null,
    actorId: r.actor_id ?? null, createdAt: r.created_at,
  };
}

function rfqFromRow(r: any): Rfq {
  return {
    id: r.id, opportunityId: r.opportunity_id, brandId: r.brand_id,
    receivedAt: r.received_at, reference: r.reference ?? null,
    specifications: (r.specifications as Record<string, unknown>) ?? {},
    quantities: (r.quantities as Record<string, unknown>) ?? {},
    targetPrice: r.target_price ?? null, currency: r.currency ?? null,
    responseDeadline: r.response_deadline ?? null, sourceId: r.source_id ?? null,
    status: r.status, createdAt: r.created_at, updatedAt: r.updated_at,
  };
}

function orderFromRow(r: any): Order {
  return {
    id: r.id, brandId: r.brand_id, opportunityId: r.opportunity_id,
    value: r.value, currency: r.currency, notes: r.notes ?? null,
    closedAt: r.closed_at, createdAt: r.created_at,
  };
}

function quotationFromRow(r: any): Quotation {
  return {
    id: r.id, opportunityId: r.opportunity_id, rfqId: r.rfq_id ?? null,
    brandId: r.brand_id, items: (r.items as Record<string, unknown>) ?? {},
    totalAmount: r.total_amount ?? null, currency: r.currency ?? null,
    status: r.status, submittedAt: r.submitted_at ?? null, notes: r.notes ?? null,
    createdAt: r.created_at, updatedAt: r.updated_at,
  };
}

function capabilityFromRow(r: any): ManufacturerCapability {
  return {
    id: r.id, companyId: r.company_id, categorySlug: r.category_slug,
    attributes: (r.attributes as ManufacturerAttributes) ?? {},
    sourceId: r.source_id, createdAt: r.created_at, updatedAt: r.updated_at,
  };
}

function matchFromRow(r: any): SupplierMatch {
  return {
    id: r.id, requirementId: r.requirement_id,
    manufacturerCompanyId: r.manufacturer_company_id, brandId: r.brand_id,
    matchScore: r.match_score ?? null,
    matchExplanation: (r.match_explanation as Record<string, unknown>) ?? {},
    pricePosition: r.price_position ?? null,
    qualityNotes: r.quality_notes ?? null, complianceNotes: r.compliance_notes ?? null,
    deliveryNotes: r.delivery_notes ?? null, status: r.status,
    createdAt: r.created_at, updatedAt: r.updated_at,
  };
}
