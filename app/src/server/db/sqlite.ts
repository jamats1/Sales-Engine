import { createRequire } from "node:module";
import { mkdirSync } from "node:fs";
import path from "node:path";
import { randomUUID } from "node:crypto";
import { SQLITE_SCHEMA } from "./schema-sqlite";
import { applySqliteMigrations } from "./migrations-sqlite";
import { emailSqliteMethods } from "./email-sqlite";
import { normalizePersonName } from "@/server/normalize/name";
import type { BusinessProfile } from "@/server/business-profile";
import type {
  AccountProfile, AuditEvent, Brand, BrandCompany, BrandRole, BrandWithRole, BudgetSettings, CatalogLink,
  Company,
  CompanyDetail, CompanyListItem, CompanyListQuery, CompanyStatus, Contact, ContactListItem,
  ContactPatch, ContactReviewStatus, DashboardStats, DiscoveryFilters, DiscoveryJob, DocumentedProject,
  EmailStatus, EmailVerificationResult, EnrichmentCandidate,
  Evidence, EvidenceWithSource, IcpSegment, JobOutcome, JobResult, NewAccountProfile, NewCatalogLink, NewCompany,
  NewContact, NewIcpSegment, NewProviderAttempt, NewQualificationScore, NewSignal, NewTender,
  NewTenderRelevance, ProviderAttempt,
  ProviderPerformance, ProviderSettings, ProviderSettingsPatch, QualificationScore, Repository,
  Product, NewProduct, NewCompanyProductMatch, CompanyProductMatchItem,
  DraftReviewStatus, NewPersonalizedEmailDraft, PersonalizedEmailDraftItem,
  QualityEntityType, QualityReviewStatus, QualityDisposition, NewQualityValidation, QualityValidationItem,
  ScoringConfig, ScoringWeights, Signal, SignalListItem, SignalStatus, Source, TargetConfig,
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

// node:sqlite is a Node 22.5+ builtin; loaded via createRequire so bundlers
// (Vite/Vitest) that don't yet list it as a builtin leave it to the runtime.
const { DatabaseSync } = createRequire(import.meta.url)("node:sqlite") as typeof import("node:sqlite");
type DatabaseSyncInstance = InstanceType<typeof DatabaseSync>;

const now = () => new Date().toISOString();
const uuid = () => randomUUID();

function parseJson<T>(v: unknown, fallback: T): T {
  if (v == null) return fallback;
  try {
    return JSON.parse(String(v)) as T;
  } catch {
    return fallback;
  }
}

function brandFromRow(r: any): Brand {
  return {
    id: r.id, slug: r.slug, name: r.name, domain: r.domain ?? null,
    active: !!r.active,
    targetConfig: parseJson<TargetConfig>(r.target_config, {} as TargetConfig),
    scoringConfig: parseJson<ScoringConfig>(r.scoring_config, { weights: { industry: 30, buyerRole: 25, sourcing: 20, signal: 15, geography: 10 } }),
    businessProfile: parseJson<BusinessProfile | undefined>(r.business_profile, undefined),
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
    scoreExplanation: r.score_explanation ? parseJson(r.score_explanation, null) : null,
    flags: parseJson<string[]>(r.flags, []), notes: r.notes ?? null, updatedAt: r.updated_at,
  };
}

function jobFromRow(r: any): DiscoveryJob {
  return {
    id: r.id, brandId: r.brand_id, brandName: r.brand_name ?? undefined,
    filters: parseJson<DiscoveryFilters>(r.filters, { provider: "csv", geography: "worldwide", niche: "", buyerType: "" }),
    status: r.status, requestedCount: r.requested_count, foundCount: r.found_count,
    acceptedCount: r.accepted_count, duplicateCount: r.duplicate_count,
    rejectedCount: r.rejected_count, needsReviewCount: r.needs_review_count,
    error: r.error ?? null, attempts: r.attempts, maxAttempts: r.max_attempts,
    runAfter: r.run_after ?? null, lockedBy: r.locked_by ?? null, lockedAt: r.locked_at ?? null,
    createdBy: r.created_by ?? null, createdAt: r.created_at,
    startedAt: r.started_at ?? null, finishedAt: r.finished_at ?? null,
  };
}

export class SqliteRepository implements Repository {
  readonly driver = "sqlite" as const;
  private db: DatabaseSyncInstance;

  constructor(dbPath: string) {
    if (dbPath !== ":memory:") {
      mkdirSync(path.dirname(path.resolve(dbPath)), { recursive: true });
    }
    this.db = new DatabaseSync(dbPath);
    this.db.exec(SQLITE_SCHEMA);
    // Versioned additive migrations for existing databases (see migrations-sqlite.ts).
    applySqliteMigrations(
      (sql) => this.db.exec(sql),
      (version) => !!this.db.prepare("SELECT version FROM schema_migrations WHERE version = ?").get(version),
      (version) => { this.db.prepare("INSERT INTO schema_migrations (version) VALUES (?)").run(version); },
    );
  }

  private q(sql: string) {
    return this.db.prepare(sql);
  }

  // ── auth / tenancy ──────────────────────────────────────────
  async getUserByEmail(email: string) {
    const r = this.q("SELECT * FROM users WHERE email = ?").get(email.toLowerCase()) as any;
    if (!r) return null;
    return { id: r.id, email: r.email, name: r.name ?? null, passwordHash: r.password_hash ?? null };
  }

  async createUser(email: string, name: string | null, password: string) {
    const bcrypt = (await import("bcryptjs")).default;
    const passwordHash = await bcrypt.hash(password, 10);
    const id = uuid();
    this.q("INSERT INTO users (id, email, name, password_hash) VALUES (?, ?, ?, ?)").run(
      id, email.toLowerCase(), name, passwordHash,
    );
    return id;
  }

  async addMembership(userId: string, brandId: string, role: BrandRole) {
    this.q("INSERT OR IGNORE INTO memberships (user_id, brand_id, role) VALUES (?, ?, ?)").run(userId, brandId, role);
  }

  async getUserMembership(userId: string, brandId: string) {
    const r = this.q("SELECT role FROM memberships WHERE user_id = ? AND brand_id = ?").get(userId, brandId) as any;
    return (r?.role as BrandRole) ?? null;
  }

  async listBrandMembers(brandId: string) {
    const rows = this.q(
      `SELECT u.id AS user_id, u.email, u.name, m.role
       FROM memberships m JOIN users u ON u.id = m.user_id
       WHERE m.brand_id = ? ORDER BY u.email`,
    ).all(brandId) as any[];
    return rows.map((r) => ({ userId: r.user_id, email: r.email, name: r.name ?? null, role: r.role as BrandRole }));
  }

  async updateMembershipRole(userId: string, brandId: string, role: BrandRole) {
    this.q("UPDATE memberships SET role = ? WHERE user_id = ? AND brand_id = ?").run(role, userId, brandId);
  }

  async removeMembership(userId: string, brandId: string) {
    this.q("DELETE FROM memberships WHERE user_id = ? AND brand_id = ?").run(userId, brandId);
  }

  async getUserBrands(userId: string): Promise<BrandWithRole[]> {
    const rows = this.q(
      `SELECT b.*, m.role FROM brands b JOIN memberships m ON m.brand_id = b.id
       WHERE m.user_id = ? AND b.active = 1 ORDER BY b.name`,
    ).all(userId) as any[];
    return rows.map((r) => ({ ...brandFromRow(r), role: r.role as BrandRole }));
  }

  // ── brands ─────────────────────────────────────────────────
  async listBrands(): Promise<Brand[]> {
    return (this.q("SELECT * FROM brands ORDER BY name").all() as any[]).map(brandFromRow);
  }

  async getBrand(idOrSlug: string): Promise<Brand | null> {
    const r = this.q("SELECT * FROM brands WHERE id = ? OR slug = ?").get(idOrSlug, idOrSlug) as any;
    return r ? brandFromRow(r) : null;
  }

  async upsertBrand(b: Omit<Brand, "id" | "createdAt"> & { id?: string }): Promise<string> {
    const id = b.id ?? uuid();
    this.q(
      `INSERT INTO brands (id, slug, name, domain, active, target_config, scoring_config, business_profile)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT(slug) DO UPDATE SET name=excluded.name, domain=excluded.domain,
         active=excluded.active, target_config=excluded.target_config, scoring_config=excluded.scoring_config,
         business_profile=excluded.business_profile`,
    ).run(id, b.slug, b.name, b.domain, b.active ? 1 : 0, JSON.stringify(b.targetConfig), JSON.stringify(b.scoringConfig), JSON.stringify(b.businessProfile ?? null));
    const r = this.q("SELECT id FROM brands WHERE slug = ?").get(b.slug) as any;
    return r.id as string;
  }

  async updateBrandConfigs(id: string, targetConfig: TargetConfig, scoringConfig: ScoringConfig) {
    this.q("UPDATE brands SET target_config = ?, scoring_config = ? WHERE id = ?").run(
      JSON.stringify(targetConfig), JSON.stringify(scoringConfig), id,
    );
  }

  async updateBusinessProfile(id: string, profile: BusinessProfile) {
    this.q("UPDATE brands SET business_profile = ? WHERE id = ?").run(JSON.stringify(profile), id);
  }

  // ── companies ──────────────────────────────────────────────
  async findCompanyByDomain(domain: string): Promise<Company | null> {
    const r = this.q("SELECT * FROM companies WHERE normalized_domain = ?").get(domain) as any;
    return r ? companyFromRow(r) : null;
  }

  async findCompanyByNameCountry(canonicalName: string, countryCode: string | null): Promise<Company | null> {
    const r = this.q(
      "SELECT * FROM companies WHERE canonical_name = ? AND COALESCE(country_code,'') = COALESCE(?, '') LIMIT 1",
    ).get(canonicalName, countryCode) as any;
    return r ? companyFromRow(r) : null;
  }

  async countCompanies(): Promise<number> {
    const r = this.q("SELECT COUNT(*) AS n FROM companies").get() as any;
    return r.n as number;
  }

  async insertCompany(c: NewCompany): Promise<Company> {
    const id = uuid();
    this.q(
      `INSERT INTO companies (id, canonical_name, display_name, normalized_domain, website,
        country_code, industry, description, buyer_type, buying_signal)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    ).run(id, c.canonicalName, c.displayName, c.normalizedDomain, c.website, c.countryCode,
      c.industry, c.description, c.buyerType, c.buyingSignal);
    return (await this.findCompanyById(id))!;
  }

  private async findCompanyById(id: string): Promise<Company | null> {
    const r = this.q("SELECT * FROM companies WHERE id = ?").get(id) as any;
    return r ? companyFromRow(r) : null;
  }

  async updateCompany(brandId: string, companyId: string, patch: Partial<NewCompany>, actorId: string | null) {
    const fields: string[] = [];
    const vals: unknown[] = [];
    const map: Record<string, string> = {
      canonicalName: "canonical_name", displayName: "display_name", normalizedDomain: "normalized_domain",
      website: "website", countryCode: "country_code", industry: "industry",
      description: "description", buyerType: "buyer_type", buyingSignal: "buying_signal",
    };
    for (const [k, col] of Object.entries(map)) {
      if (k in patch) { fields.push(`${col} = ?`); vals.push((patch as any)[k]); }
    }
    if (fields.length === 0) return;
    fields.push("updated_at = ?"); vals.push(now(), companyId);
    this.q(`UPDATE companies SET ${fields.join(", ")} WHERE id = ?`).run(...(vals as any[]));
    await this.insertAuditEvent({ actorId, brandId, entity: "company", entityId: companyId, action: "update", metadata: { patch } });
  }

  async getBrandCompany(brandId: string, companyId: string): Promise<BrandCompany | null> {
    const r = this.q("SELECT * FROM brand_companies WHERE brand_id = ? AND company_id = ?").get(brandId, companyId) as any;
    return r ? brandCompanyFromRow(r) : null;
  }

  async upsertBrandCompany(bc: Omit<BrandCompany, "updatedAt">) {
    this.q(
      `INSERT INTO brand_companies (brand_id, company_id, status, fit_score, confidence, score_explanation, flags, notes)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT(brand_id, company_id) DO UPDATE SET
         status=excluded.status, fit_score=excluded.fit_score, confidence=excluded.confidence,
         score_explanation=excluded.score_explanation, flags=excluded.flags,
         notes=COALESCE(excluded.notes, brand_companies.notes), updated_at=strftime('%Y-%m-%dT%H:%M:%fZ','now')`,
    ).run(bc.brandId, bc.companyId, bc.status, bc.fitScore, bc.confidence,
      bc.scoreExplanation ? JSON.stringify(bc.scoreExplanation) : null,
      JSON.stringify(bc.flags ?? []), bc.notes);
  }

  async listBrandCompanies(brandId: string, q: CompanyListQuery): Promise<{ items: CompanyListItem[]; total: number }> {
    const where = ["bc.brand_id = ?"];
    const vals: unknown[] = [brandId];
    if (q.q) {
      where.push("(c.display_name LIKE ? OR c.normalized_domain LIKE ? OR c.description LIKE ?)");
      const like = `%${q.q}%`;
      vals.push(like, like, like);
    }
    if (q.status) { where.push("bc.status = ?"); vals.push(q.status); }
    if (q.country) { where.push("c.country_code = ?"); vals.push(q.country.toUpperCase()); }
    if (q.industry) { where.push("c.industry LIKE ?"); vals.push(`%${q.industry}%`); }
    const sortCol: Record<string, string> = {
      name: "c.display_name", fit: "bc.fit_score", confidence: "bc.confidence",
      updated: "bc.updated_at", country: "c.country_code",
    };
    const order = `ORDER BY ${sortCol[q.sort ?? "updated"] ?? "bc.updated_at"} ${q.dir === "asc" ? "ASC" : "DESC"} NULLS LAST`;
    const limit = Math.min(q.limit ?? 50, 1000);
    const offset = q.offset ?? 0;
    const total = (this.q(
      `SELECT COUNT(*) AS n FROM brand_companies bc JOIN companies c ON c.id = bc.company_id WHERE ${where.join(" AND ")}`,
    ).get(...(vals as any[])) as any).n as number;
    const rows = this.q(
      `SELECT c.*, bc.status AS bc_status, bc.fit_score AS bc_fit, bc.confidence AS bc_conf, bc.flags AS bc_flags
       FROM brand_companies bc JOIN companies c ON c.id = bc.company_id
       WHERE ${where.join(" AND ")} ${order} LIMIT ? OFFSET ?`,
    ).all(...(vals as any[]), limit, offset) as any[];
    const items: CompanyListItem[] = rows.map((r) => ({
      ...companyFromRow(r), brandStatus: r.bc_status, fitScore: r.bc_fit ?? null,
      confidence: r.bc_conf ?? null, flags: parseJson<string[]>(r.bc_flags, []),
    }));
    return { items, total };
  }

  async getCompanyDetail(brandId: string, companyId: string): Promise<CompanyDetail | null> {
    const c = await this.findCompanyById(companyId);
    const bc = await this.getBrandCompany(brandId, companyId);
    if (!c || !bc) return null;
    const evRows = this.q(
      `SELECT e.*, s.source_url, s.provider AS source_provider
       FROM company_evidence e LEFT JOIN sources s ON s.id = e.source_id
       WHERE e.company_id = ? ORDER BY e.observed_at DESC`,
    ).all(companyId) as any[];
    const evidence: EvidenceWithSource[] = evRows.map((r) => ({
      id: r.id, companyId: r.company_id, sourceId: r.source_id ?? null,
      claimType: r.claim_type, claimText: r.claim_text, excerpt: r.excerpt ?? null,
      observedAt: r.observed_at, confidence: r.confidence ?? null,
      sourceUrl: r.source_url ?? null, sourceProvider: r.source_provider ?? null,
    }));
    const histRows = this.q(
      "SELECT * FROM audit_events WHERE entity = 'company' AND entity_id = ? ORDER BY created_at DESC LIMIT 50",
    ).all(companyId) as any[];
    return { ...c, brand: bc, evidence, history: histRows.map(auditFromRow) };
  }

  async setBrandCompanyStatus(brandId: string, companyIds: string[], status: CompanyStatus, actorId: string | null) {
    const stmt = this.q(
      "UPDATE brand_companies SET status = ?, updated_at = ? WHERE brand_id = ? AND company_id = ?",
    );
    let n = 0;
    for (const id of companyIds) {
      const res = stmt.run(status, now(), brandId, id);
      n += Number(res.changes);
      await this.insertAuditEvent({ actorId, brandId, entity: "company", entityId: id, action: `status:${status}`, metadata: {} });
    }
    return n;
  }

  async setBrandCompanyNotes(brandId: string, companyId: string, notes: string, actorId: string | null) {
    this.q("UPDATE brand_companies SET notes = ?, updated_at = ? WHERE brand_id = ? AND company_id = ?").run(
      notes, now(), brandId, companyId,
    );
    await this.insertAuditEvent({ actorId, brandId, entity: "company", entityId: companyId, action: "note", metadata: { notes } });
  }

  // ── sources & evidence ─────────────────────────────────────
  async insertSource(s: Omit<Source, "id" | "accessedAt"> & { accessedAt?: string }): Promise<Source> {
    const id = uuid();
    const accessedAt = s.accessedAt ?? now();
    this.q(
      "INSERT INTO sources (id, provider, source_url, accessed_at, title, source_type, usage_rights, job_id) VALUES (?, ?, ?, ?, ?, ?, ?, ?)",
    ).run(id, s.provider, s.sourceUrl, accessedAt, s.title, s.sourceType, s.usageRights, s.jobId);
    return { id, accessedAt, ...s };
  }

  async insertEvidence(e: Omit<Evidence, "id">): Promise<Evidence> {
    const id = uuid();
    this.q(
      "INSERT INTO company_evidence (id, company_id, source_id, claim_type, claim_text, excerpt, observed_at, confidence) VALUES (?, ?, ?, ?, ?, ?, ?, ?)",
    ).run(id, e.companyId, e.sourceId, e.claimType, e.claimText, e.excerpt, e.observedAt, e.confidence);
    return { id, ...e };
  }

  async listBrandSources(brandId: string, limit = 100, offset = 0) {
    const base = `FROM sources s
       JOIN company_evidence e ON e.source_id = s.id
       JOIN brand_companies bc ON bc.company_id = e.company_id AND bc.brand_id = ?`;
    const total = (this.q(`SELECT COUNT(DISTINCT s.id) AS n ${base}`).get(brandId) as any).n as number;
    const rows = this.q(
      `SELECT DISTINCT s.*, c.display_name AS company_name ${base}
       JOIN companies c ON c.id = e.company_id
       ORDER BY s.accessed_at DESC LIMIT ? OFFSET ?`,
    ).all(brandId, limit, offset) as any[];
    return {
      total,
      items: rows.map((r) => ({
        id: r.id, provider: r.provider, sourceUrl: r.source_url ?? null, accessedAt: r.accessed_at,
        title: r.title ?? null, sourceType: r.source_type, usageRights: r.usage_rights ?? null,
        jobId: r.job_id ?? null, companyName: r.company_name ?? null,
      })),
    };
  }

  // ── discovery jobs ─────────────────────────────────────────
  async createJob(brandId: string, filters: DiscoveryFilters, requestedCount: number, createdBy: string | null, maxAttempts: number): Promise<DiscoveryJob> {
    const id = uuid();
    this.q(
      `INSERT INTO discovery_jobs (id, brand_id, filters, requested_count, created_by, max_attempts)
       VALUES (?, ?, ?, ?, ?, ?)`,
    ).run(id, brandId, JSON.stringify(filters), requestedCount, createdBy, maxAttempts);
    await this.insertAuditEvent({ actorId: createdBy, brandId, entity: "discovery_job", entityId: id, action: "create", metadata: { filters, requestedCount } });
    return (await this.getJob(id))!;
  }

  async getJob(id: string): Promise<DiscoveryJob | null> {
    const r = this.q(
      `SELECT j.*, b.name AS brand_name FROM discovery_jobs j JOIN brands b ON b.id = j.brand_id WHERE j.id = ?`,
    ).get(id) as any;
    return r ? jobFromRow(r) : null;
  }

  async listJobs(brandId: string, limit = 50): Promise<DiscoveryJob[]> {
    const rows = this.q(
      `SELECT j.*, b.name AS brand_name FROM discovery_jobs j JOIN brands b ON b.id = j.brand_id
       WHERE j.brand_id = ? ORDER BY j.created_at DESC LIMIT ?`,
    ).all(brandId, limit) as any[];
    return rows.map(jobFromRow);
  }

  async claimNextJob(workerId: string, leaseSeconds: number): Promise<DiscoveryJob | null> {
    // Atomic claim: pick oldest runnable job whose lease is free/expired.
    const leaseCutoff = new Date(Date.now() - leaseSeconds * 1000).toISOString();
    const candidate = this.q(
      `SELECT * FROM discovery_jobs
       WHERE status = 'queued' AND (run_after IS NULL OR run_after <= ?)
         AND (locked_at IS NULL OR locked_at <= ?)
       ORDER BY created_at ASC LIMIT 1`,
    ).get(now(), leaseCutoff) as any;
    if (!candidate) return null;
    const res = this.q(
      `UPDATE discovery_jobs SET status='running', locked_by=?, locked_at=?, started_at=COALESCE(started_at, ?), attempts=attempts+1
       WHERE id = ? AND status = 'queued'`,
    ).run(workerId, now(), now(), candidate.id);
    if (Number(res.changes) === 0) return null; // lost the race
    return this.getJob(candidate.id);
  }

  async releaseJobClaim(jobId: string, workerId: string) {
    this.q("UPDATE discovery_jobs SET locked_by=NULL, locked_at=NULL WHERE id = ? AND locked_by = ?").run(jobId, workerId);
  }

  async rescheduleJob(jobId: string, runAfter: string, error: string | null) {
    this.q(
      "UPDATE discovery_jobs SET status='queued', run_after=?, error=?, locked_by=NULL, locked_at=NULL WHERE id = ?",
    ).run(runAfter, error, jobId);
  }

  async completeJob(jobId: string, counts: { found: number; accepted: number; duplicate: number; rejected: number; needsReview: number }) {
    this.q(
      `UPDATE discovery_jobs SET status='succeeded', found_count=?, accepted_count=?, duplicate_count=?,
       rejected_count=?, needs_review_count=?, error=NULL, locked_by=NULL, locked_at=NULL, finished_at=? WHERE id = ?`,
    ).run(counts.found, counts.accepted, counts.duplicate, counts.rejected, counts.needsReview, now(), jobId);
  }

  async failJob(jobId: string, error: string) {
    this.q(
      "UPDATE discovery_jobs SET status='failed', error=?, locked_by=NULL, locked_at=NULL, finished_at=? WHERE id = ?",
    ).run(error, now(), jobId);
  }

  async insertJobResult(r: { jobId: string; companyId: string | null; outcome: JobOutcome; reason: string | null; identityKey: string }): Promise<boolean> {
    const res = this.q(
      `INSERT OR IGNORE INTO job_results (id, job_id, company_id, outcome, reason, identity_key)
       VALUES (?, ?, ?, ?, ?, ?)`,
    ).run(uuid(), r.jobId, r.companyId, r.outcome, r.reason, r.identityKey);
    return Number(res.changes) > 0;
  }

  async listJobResults(jobId: string, limit = 200): Promise<(JobResult & { companyName: string | null })[]> {
    const rows = this.q(
      `SELECT r.*, c.display_name AS company_name FROM job_results r
       LEFT JOIN companies c ON c.id = r.company_id WHERE r.job_id = ? ORDER BY r.created_at ASC LIMIT ?`,
    ).all(jobId, limit) as any[];
    return rows.map((r) => ({
      id: r.id, jobId: r.job_id, companyId: r.company_id ?? null, outcome: r.outcome,
      reason: r.reason ?? null, identityKey: r.identity_key, createdAt: r.created_at,
      companyName: r.company_name ?? null,
    }));
  }

  // ── audit & stats ──────────────────────────────────────────
  async insertAuditEvent(e: { actorId: string | null; brandId: string | null; entity: string; entityId: string | null; action: string; metadata?: Record<string, unknown> }) {
    let email: string | null = null;
    if (e.actorId) {
      const u = this.q("SELECT email FROM users WHERE id = ?").get(e.actorId) as any;
      email = u?.email ?? null;
    }
    this.q(
      "INSERT INTO audit_events (id, actor_id, actor_email, brand_id, entity, entity_id, action, metadata) VALUES (?, ?, ?, ?, ?, ?, ?, ?)",
    ).run(uuid(), e.actorId, email, e.brandId, e.entity, e.entityId, e.action, JSON.stringify(e.metadata ?? {}));
  }

  async getDashboardStats(brandId: string): Promise<DashboardStats> {
    const statusRows = this.q(
      "SELECT status, COUNT(*) AS n FROM brand_companies WHERE brand_id = ? GROUP BY status",
    ).all(brandId) as any[];
    const byStatus: DashboardStats["byStatus"] = { new: 0, needs_review: 0, approved: 0, rejected: 0 };
    let totalCompanies = 0;
    for (const r of statusRows) { byStatus[r.status as CompanyStatus] = r.n; totalCompanies += r.n; }
    const byCountry = (this.q(
      `SELECT COALESCE(c.country_code,'?') AS country, COUNT(*) AS count FROM brand_companies bc
       JOIN companies c ON c.id = bc.company_id WHERE bc.brand_id = ? GROUP BY c.country_code ORDER BY count DESC LIMIT 12`,
    ).all(brandId) as any[]).map((r) => ({ country: r.country, count: r.count }));
    const byProvider = (this.q(
      `SELECT s.provider, COUNT(DISTINCT bc.company_id) AS count FROM brand_companies bc
       JOIN company_evidence e ON e.company_id = bc.company_id
       JOIN sources s ON s.id = e.source_id
       WHERE bc.brand_id = ? GROUP BY s.provider ORDER BY count DESC`,
    ).all(brandId) as any[]).map((r) => ({ provider: r.provider, count: r.count }));
    const jobRows = this.q("SELECT status, COUNT(*) AS n FROM discovery_jobs WHERE brand_id = ? GROUP BY status").all(brandId) as any[];
    const jobs = { total: 0, queued: 0, running: 0, succeeded: 0, failed: 0 };
    for (const r of jobRows) { (jobs as any)[r.status] = r.n; jobs.total += r.n; }
    const duplicates = (this.q(
      `SELECT COUNT(*) AS n FROM job_results jr JOIN discovery_jobs j ON j.id = jr.job_id
       WHERE j.brand_id = ? AND jr.outcome = 'duplicate'`,
    ).get(brandId) as any).n as number;
    const providerUsage = (this.q(
      "SELECT provider, SUM(calls) AS calls FROM provider_usage GROUP BY provider",
    ).all() as any[]).map((r) => ({ provider: r.provider, calls: r.calls }));
    const recentJobs = await this.listJobs(brandId, 5);
    return { totalCompanies, byStatus, byCountry, byProvider, jobs, duplicates, providerUsage, recentJobs };
  }

  async recordProviderUsage(provider: string, calls: number) {
    const day = now().slice(0, 10);
    this.q(
      `INSERT INTO provider_usage (provider, day, calls) VALUES (?, ?, ?)
       ON CONFLICT(provider, day) DO UPDATE SET calls = calls + excluded.calls`,
    ).run(provider, day, calls);
  }

  // ── ICP segments (Phase C) ─────────────────────────────────
  async listIcpSegments(brandId: string, opts?: { includeInactive?: boolean }): Promise<IcpSegment[]> {
    const sql = opts?.includeInactive
      ? "SELECT * FROM icp_segments WHERE brand_id = ? ORDER BY name"
      : "SELECT * FROM icp_segments WHERE brand_id = ? AND is_active = 1 ORDER BY name";
    return (this.q(sql).all(brandId) as any[]).map(segmentFromRow);
  }

  async getIcpSegment(brandId: string, segmentId: string): Promise<IcpSegment | null> {
    const r = this.q("SELECT * FROM icp_segments WHERE brand_id = ? AND id = ?").get(brandId, segmentId) as any;
    return r ? segmentFromRow(r) : null;
  }

  async createIcpSegment(seg: NewIcpSegment): Promise<IcpSegment> {
    const id = uuid();
    // Unique (brand_id, name) violation propagates — callers surface it as a validation error.
    this.q(
      `INSERT INTO icp_segments (id, brand_id, name, description, is_active, countries, industries,
        sub_industries, company_types, company_sizes, buyer_profiles, product_categories,
        exclusion_criteria, scoring_weights, created_by)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    ).run(id, seg.brandId, seg.name, seg.description, seg.isActive ? 1 : 0,
      JSON.stringify(seg.countries), JSON.stringify(seg.industries), JSON.stringify(seg.subIndustries),
      JSON.stringify(seg.companyTypes), JSON.stringify(seg.companySizes), JSON.stringify(seg.buyerProfiles),
      JSON.stringify(seg.productCategories), JSON.stringify(seg.exclusionCriteria),
      seg.scoringWeights ? JSON.stringify(seg.scoringWeights) : null, seg.createdBy);
    return (await this.getIcpSegment(seg.brandId, id))!;
  }

  async updateIcpSegment(brandId: string, segmentId: string, patch: Partial<Omit<NewIcpSegment, "brandId" | "createdBy">>): Promise<IcpSegment | null> {
    const jsonCols = new Set(["countries", "industries", "subIndustries", "companyTypes", "companySizes", "buyerProfiles", "productCategories", "exclusionCriteria", "scoringWeights"]);
    const map: Record<string, string> = {
      name: "name", description: "description", isActive: "is_active", countries: "countries",
      industries: "industries", subIndustries: "sub_industries", companyTypes: "company_types",
      companySizes: "company_sizes", buyerProfiles: "buyer_profiles", productCategories: "product_categories",
      exclusionCriteria: "exclusion_criteria", scoringWeights: "scoring_weights",
    };
    const fields: string[] = [];
    const vals: unknown[] = [];
    for (const [k, col] of Object.entries(map)) {
      if (!(k in patch)) continue;
      fields.push(`${col} = ?`);
      const v = (patch as any)[k];
      vals.push(jsonCols.has(k) ? (v == null ? null : JSON.stringify(v)) : k === "isActive" ? (v ? 1 : 0) : v);
    }
    if (fields.length === 0) return this.getIcpSegment(brandId, segmentId);
    fields.push("updated_at = ?");
    vals.push(now(), brandId, segmentId);
    this.q(`UPDATE icp_segments SET ${fields.join(", ")} WHERE brand_id = ? AND id = ?`).run(...(vals as any[]));
    return this.getIcpSegment(brandId, segmentId);
  }

  async setIcpSegmentActive(brandId: string, segmentId: string, active: boolean) {
    this.q("UPDATE icp_segments SET is_active = ?, updated_at = ? WHERE brand_id = ? AND id = ?")
      .run(active ? 1 : 0, now(), brandId, segmentId);
  }

  // ── catalog links (Phase 4) ─────────────────────────────────
  async listCatalogLinks(brandId: string): Promise<CatalogLink[]> {
    const rows = this.q("SELECT * FROM catalog_links WHERE brand_id = ? ORDER BY label").all(brandId) as any[];
    return rows.map((r) => ({
      id: r.id, brandId: r.brand_id, label: r.label, url: r.url,
      industryTag: r.industry_tag ?? null, isDefault: !!r.is_default, createdAt: r.created_at,
    }));
  }

  async createCatalogLink(c: NewCatalogLink): Promise<string> {
    const id = uuid();
    this.q(
      "INSERT INTO catalog_links (id, brand_id, label, url, industry_tag, is_default) VALUES (?, ?, ?, ?, ?, ?)",
    ).run(id, c.brandId, c.label, c.url, c.industryTag, c.isDefault ? 1 : 0);
    return id;
  }

  async deleteCatalogLink(brandId: string, id: string) {
    this.q("DELETE FROM catalog_links WHERE brand_id = ? AND id = ?").run(brandId, id);
  }

  // ── product catalog & matching (Phase 7) ───────────────────
  async listProducts(brandId: string): Promise<Product[]> {
    const rows = this.q("SELECT * FROM products WHERE brand_id = ? ORDER BY catalog_name, category").all(brandId) as any[];
    return rows.map((r) => ({
      id: r.id, brandId: r.brand_id, catalogName: r.catalog_name, category: r.category,
      description: r.description, industries: JSON.parse(r.industries ?? "[]"),
      sourceUrl: r.source_url ?? null, createdAt: r.created_at,
    }));
  }

  async createProduct(p: NewProduct): Promise<string> {
    const id = uuid();
    this.q(
      "INSERT INTO products (id, brand_id, catalog_name, category, description, industries, source_url) VALUES (?, ?, ?, ?, ?, ?, ?)",
    ).run(id, p.brandId, p.catalogName, p.category, p.description, JSON.stringify(p.industries), p.sourceUrl);
    return id;
  }

  async replaceCompanyProductMatches(brandId: string, companyId: string, matches: NewCompanyProductMatch[]): Promise<void> {
    this.q("DELETE FROM company_product_matches WHERE brand_id = ? AND company_id = ?").run(brandId, companyId);
    for (const m of matches) {
      this.q(
        "INSERT INTO company_product_matches (id, brand_id, company_id, product_id, classification, match_score, reasoning, recommended_approach) VALUES (?, ?, ?, ?, ?, ?, ?, ?)",
      ).run(uuid(), m.brandId, m.companyId, m.productId, m.classification, m.matchScore, m.reasoning, m.recommendedApproach);
    }
  }

  async listCompanyProductMatches(brandId: string, companyId: string): Promise<CompanyProductMatchItem[]> {
    const rows = this.q(
      `SELECT cpm.*, p.category AS product_category, p.catalog_name AS product_catalog_name, p.source_url AS product_source_url
       FROM company_product_matches cpm JOIN products p ON p.id = cpm.product_id
       WHERE cpm.brand_id = ? AND cpm.company_id = ? ORDER BY cpm.match_score DESC`,
    ).all(brandId, companyId) as any[];
    return rows.map((r) => ({
      id: r.id, brandId: r.brand_id, companyId: r.company_id, productId: r.product_id,
      classification: r.classification, matchScore: r.match_score, reasoning: r.reasoning,
      recommendedApproach: r.recommended_approach ?? null, computedAt: r.computed_at,
      productCategory: r.product_category, productCatalogName: r.product_catalog_name,
      productSourceUrl: r.product_source_url ?? null,
    }));
  }

  // ── personalized email drafts (Phase 7) ────────────────────
  async createPersonalizedEmailDraft(d: NewPersonalizedEmailDraft): Promise<string> {
    const id = uuid();
    this.q(
      "INSERT INTO personalized_email_drafts (id, brand_id, company_id, contact_id, campaign_id, subject, body, basis) VALUES (?, ?, ?, ?, ?, ?, ?, ?)",
    ).run(id, d.brandId, d.companyId, d.contactId, d.campaignId, d.subject, d.body, d.basis);
    return id;
  }

  async listPersonalizedEmailDrafts(brandId: string, opts?: { campaignId?: string; companyId?: string; reviewStatus?: DraftReviewStatus; limit?: number }): Promise<PersonalizedEmailDraftItem[]> {
    const clauses = ["ped.brand_id = ?"];
    const params: (string | number)[] = [brandId];
    if (opts?.campaignId) { clauses.push("ped.campaign_id = ?"); params.push(opts.campaignId); }
    if (opts?.companyId) { clauses.push("ped.company_id = ?"); params.push(opts.companyId); }
    if (opts?.reviewStatus) { clauses.push("ped.review_status = ?"); params.push(opts.reviewStatus); }
    const limit = opts?.limit ?? 200;
    const rows = this.q(
      `SELECT ped.*, c.display_name AS company_name, ct.full_name AS contact_name, ct.email AS contact_email
       FROM personalized_email_drafts ped
       JOIN companies c ON c.id = ped.company_id
       LEFT JOIN contacts ct ON ct.id = ped.contact_id
       WHERE ${clauses.join(" AND ")} ORDER BY ped.generated_at DESC LIMIT ?`,
    ).all(...params, limit) as any[];
    return rows.map((r) => ({
      id: r.id, brandId: r.brand_id, companyId: r.company_id, contactId: r.contact_id ?? null,
      campaignId: r.campaign_id ?? null, subject: r.subject, body: r.body, basis: r.basis,
      reviewStatus: r.review_status, reviewedBy: r.reviewed_by ?? null, reviewedAt: r.reviewed_at ?? null,
      generatedAt: r.generated_at, companyName: r.company_name, contactName: r.contact_name ?? null,
      contactEmail: r.contact_email ?? null,
    }));
  }

  async reviewPersonalizedEmailDraft(brandId: string, draftId: string, status: DraftReviewStatus, actorId: string | null, edited?: { subject: string; body: string }): Promise<void> {
    if (edited) {
      this.q(
        "UPDATE personalized_email_drafts SET review_status = ?, reviewed_by = ?, reviewed_at = ?, subject = ?, body = ? WHERE brand_id = ? AND id = ?",
      ).run(status, actorId, now(), edited.subject, edited.body, brandId, draftId);
    } else {
      this.q(
        "UPDATE personalized_email_drafts SET review_status = ?, reviewed_by = ?, reviewed_at = ? WHERE brand_id = ? AND id = ?",
      ).run(status, actorId, now(), brandId, draftId);
    }
  }

  // ── autonomous quality control (Phase 8) ───────────────────
  async createQualityValidation(v: NewQualityValidation): Promise<string> {
    const id = uuid();
    this.q(
      `INSERT INTO quality_validations
        (id, brand_id, entity_type, entity_id, validation_version, checks_performed, confidence_score, detected_issues, proposed_corrections, evidence_refs, recommended_disposition)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    ).run(
      id, v.brandId, v.entityType, v.entityId, v.validationVersion,
      JSON.stringify(v.checksPerformed), v.confidenceScore, JSON.stringify(v.detectedIssues),
      JSON.stringify(v.proposedCorrections), JSON.stringify(v.evidenceRefs), v.recommendedDisposition,
    );
    return id;
  }

  async listQualityValidations(brandId: string, opts?: { entityType?: QualityEntityType; entityId?: string; reviewStatus?: QualityReviewStatus; disposition?: QualityDisposition; limit?: number }): Promise<QualityValidationItem[]> {
    const clauses = ["brand_id = ?"];
    const params: (string | number)[] = [brandId];
    if (opts?.entityType) { clauses.push("entity_type = ?"); params.push(opts.entityType); }
    if (opts?.entityId) { clauses.push("entity_id = ?"); params.push(opts.entityId); }
    if (opts?.reviewStatus) { clauses.push("review_status = ?"); params.push(opts.reviewStatus); }
    if (opts?.disposition) { clauses.push("recommended_disposition = ?"); params.push(opts.disposition); }
    const limit = opts?.limit ?? 500;
    const rows = this.q(
      `SELECT * FROM quality_validations WHERE ${clauses.join(" AND ")} ORDER BY validated_at DESC LIMIT ?`,
    ).all(...params, limit) as any[];

    const companyIds = rows.filter((r) => r.entity_type === "company").map((r) => r.entity_id);
    const contactIds = rows.filter((r) => r.entity_type === "contact").map((r) => r.entity_id);
    const names = new Map<string, string>();
    if (companyIds.length) {
      const placeholders = companyIds.map(() => "?").join(",");
      const crows = this.q(`SELECT id, display_name FROM companies WHERE id IN (${placeholders})`).all(...companyIds) as any[];
      for (const c of crows) names.set(c.id, c.display_name);
    }
    if (contactIds.length) {
      const placeholders = contactIds.map(() => "?").join(",");
      const crows = this.q(`SELECT id, full_name FROM contacts WHERE id IN (${placeholders})`).all(...contactIds) as any[];
      for (const c of crows) names.set(c.id, c.full_name);
    }

    return rows.map((r) => ({
      id: r.id, brandId: r.brand_id, entityType: r.entity_type, entityId: r.entity_id,
      validationVersion: r.validation_version, checksPerformed: JSON.parse(r.checks_performed),
      confidenceScore: r.confidence_score, detectedIssues: JSON.parse(r.detected_issues),
      proposedCorrections: JSON.parse(r.proposed_corrections), evidenceRefs: JSON.parse(r.evidence_refs),
      recommendedDisposition: r.recommended_disposition, reviewStatus: r.review_status,
      reviewedBy: r.reviewed_by ?? null, reviewedAt: r.reviewed_at ?? null, validatedAt: r.validated_at,
      entityName: names.get(r.entity_id) ?? "(unknown)",
    }));
  }

  async reviewQualityValidation(brandId: string, validationId: string, status: "accepted" | "rejected", actorId: string | null): Promise<void> {
    this.q(
      "UPDATE quality_validations SET review_status = ?, reviewed_by = ?, reviewed_at = ? WHERE brand_id = ? AND id = ?",
    ).run(status, actorId, now(), brandId, validationId);
  }

  // ── account profiles (Phase C) ─────────────────────────────
  async getAccountProfile(brandId: string, companyId: string): Promise<AccountProfile | null> {
    const r = this.q("SELECT * FROM account_profiles WHERE brand_id = ? AND company_id = ?").get(brandId, companyId) as any;
    return r ? accountProfileFromRow(r) : null;
  }

  async upsertAccountProfile(p: NewAccountProfile): Promise<AccountProfile> {
    this.q(
      `INSERT INTO account_profiles (brand_id, company_id, business_model, purchasing_relevance,
        documented_projects, expansion_activity, procurement_activity, sourcing_info, competitor_info,
        confidence, researched_at, data_freshness_at, researched_by)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT(brand_id, company_id) DO UPDATE SET
        business_model=excluded.business_model, purchasing_relevance=excluded.purchasing_relevance,
        documented_projects=excluded.documented_projects, expansion_activity=excluded.expansion_activity,
        procurement_activity=excluded.procurement_activity, sourcing_info=excluded.sourcing_info,
        competitor_info=excluded.competitor_info, confidence=excluded.confidence,
        researched_at=excluded.researched_at, data_freshness_at=excluded.data_freshness_at,
        researched_by=excluded.researched_by, updated_at=strftime('%Y-%m-%dT%H:%M:%fZ','now')`,
    ).run(p.brandId, p.companyId, p.businessModel, p.purchasingRelevance,
      JSON.stringify(p.documentedProjects ?? []), p.expansionActivity, p.procurementActivity,
      p.sourcingInfo, p.competitorInfo, p.confidence, p.researchedAt, p.dataFreshnessAt, p.researchedBy);
    return (await this.getAccountProfile(p.brandId, p.companyId))!;
  }

  async listAccountProfiles(brandId: string, opts?: { limit?: number; offset?: number }) {
    const limit = Math.min(opts?.limit ?? 100, 1000);
    const offset = opts?.offset ?? 0;
    const total = (this.q("SELECT COUNT(*) AS n FROM account_profiles WHERE brand_id = ?").get(brandId) as any).n as number;
    const rows = this.q(
      `SELECT ap.*, c.display_name AS company_name FROM account_profiles ap
       JOIN companies c ON c.id = ap.company_id
       WHERE ap.brand_id = ? ORDER BY ap.updated_at DESC LIMIT ? OFFSET ?`,
    ).all(brandId, limit, offset) as any[];
    return {
      total,
      items: rows.map((r) => ({ ...accountProfileFromRow(r), companyName: r.company_name ?? null })),
    };
  }

  // ── signals (Phase C) ──────────────────────────────────────
  async createSignal(s: NewSignal): Promise<{ signal: Signal; created: boolean }> {
    const id = uuid();
    const res = this.q(
      `INSERT INTO signals (id, brand_id, company_id, icp_segment_id, category, description, source_id,
        published_at, detected_at, confidence, commercial_relevance, recommended_action, expires_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT(brand_id, company_id, source_id, category) DO NOTHING`,
    ).run(id, s.brandId, s.companyId, s.icpSegmentId, s.category, s.description, s.sourceId,
      s.publishedAt, s.detectedAt ?? now(), s.confidence, s.commercialRelevance, s.recommendedAction, s.expiresAt);
    if (Number(res.changes) > 0) {
      return { signal: (await this.getSignalById(s.brandId, id))!, created: true };
    }
    const existing = this.q(
      "SELECT * FROM signals WHERE brand_id = ? AND company_id = ? AND source_id = ? AND category = ?",
    ).get(s.brandId, s.companyId, s.sourceId, s.category) as any;
    return { signal: signalFromRow(existing), created: false };
  }

  private async getSignalById(brandId: string, id: string): Promise<Signal | null> {
    const r = this.q("SELECT * FROM signals WHERE brand_id = ? AND id = ?").get(brandId, id) as any;
    return r ? signalFromRow(r) : null;
  }

  async updateSignalStatus(brandId: string, signalId: string, status: SignalStatus) {
    this.q("UPDATE signals SET status = ?, updated_at = ? WHERE brand_id = ? AND id = ?")
      .run(status, now(), brandId, signalId);
  }

  async listSignals(brandId: string, opts?: { status?: SignalStatus; companyId?: string; limit?: number; offset?: number }) {
    const where = ["sg.brand_id = ?"];
    const vals: unknown[] = [brandId];
    if (opts?.status) { where.push("sg.status = ?"); vals.push(opts.status); }
    if (opts?.companyId) { where.push("sg.company_id = ?"); vals.push(opts.companyId); }
    const limit = Math.min(opts?.limit ?? 100, 1000);
    const offset = opts?.offset ?? 0;
    const total = (this.q(`SELECT COUNT(*) AS n FROM signals sg WHERE ${where.join(" AND ")}`).get(...(vals as any[])) as any).n as number;
    const rows = this.q(
      `SELECT sg.*, c.display_name AS company_name, s.source_url AS source_url
       FROM signals sg
       JOIN companies c ON c.id = sg.company_id
       LEFT JOIN sources s ON s.id = sg.source_id
       WHERE ${where.join(" AND ")}
       ORDER BY sg.detected_at DESC LIMIT ? OFFSET ?`,
    ).all(...(vals as any[]), limit, offset) as any[];
    return {
      total,
      items: rows.map((r) => ({ ...signalFromRow(r), companyName: r.company_name ?? null, sourceUrl: r.source_url ?? null })),
    };
  }

  async expireStaleSignals(at?: string): Promise<number> {
    const res = this.q(
      "UPDATE signals SET status = 'expired', updated_at = ? WHERE status = 'active' AND expires_at IS NOT NULL AND expires_at <= ?",
    ).run(now(), at ?? now());
    return Number(res.changes);
  }

  // ── contacts (Phase C) ─────────────────────────────────────
  async createContact(c: NewContact): Promise<Contact> {
    if (c.emailStatus === "verified" && (!c.verificationProvider || !c.verifiedAt)) {
      throw new Error("email_status 'verified' requires verificationProvider and verifiedAt (genuine verifier response)");
    }
    const id = uuid();
    const fullName = normalizePersonName(c.fullName); // dedupe-safe canonical form
    // Unique (brand_id, company_id, normalized_name) violation propagates to the caller.
    this.q(
      `INSERT INTO contacts (id, brand_id, company_id, full_name, role, department, profile_url, email,
        email_status, email_source_id, verification_provider, verified_at, influence, confidence,
        source_id, review_status, phone, discovered_by, flags)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    ).run(id, c.brandId, c.companyId, fullName, c.role, c.department, c.profileUrl, c.email,
      c.emailStatus, c.emailSourceId, c.verificationProvider, c.verifiedAt, c.influence, c.confidence,
      c.sourceId, c.reviewStatus ?? "pending", c.phone ?? null, c.discoveredBy ?? null,
      JSON.stringify(c.flags ?? []));
    return (await this.getContactById(c.brandId, id))!;
  }

  private async getContactById(brandId: string, id: string): Promise<Contact | null> {
    const r = this.q("SELECT * FROM contacts WHERE brand_id = ? AND id = ?").get(brandId, id) as any;
    return r ? contactFromRow(r) : null;
  }

  async updateContact(brandId: string, contactId: string, patch: ContactPatch): Promise<Contact | null> {
    if (patch.emailStatus === "verified") {
      const existing = await this.getContactById(brandId, contactId);
      const provider = patch.verificationProvider ?? existing?.verificationProvider;
      const verifiedAt = patch.verifiedAt ?? existing?.verifiedAt;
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
    const fields: string[] = [];
    const vals: unknown[] = [];
    for (const [k, col] of Object.entries(map)) {
      if (!(k in patch)) continue;
      fields.push(`${col} = ?`);
      const v = (patch as any)[k];
      vals.push(k === "fullName" && typeof v === "string" ? normalizePersonName(v) : k === "flags" ? JSON.stringify(v) : v);
    }
    if (fields.length === 0) return this.getContactById(brandId, contactId);
    fields.push("updated_at = ?");
    vals.push(now(), brandId, contactId);
    this.q(`UPDATE contacts SET ${fields.join(", ")} WHERE brand_id = ? AND id = ?`).run(...(vals as any[]));
    return this.getContactById(brandId, contactId);
  }

  async listContacts(brandId: string, opts?: { companyId?: string; reviewStatus?: ContactReviewStatus; limit?: number; offset?: number }) {
    const where = ["ct.brand_id = ?"];
    const vals: unknown[] = [brandId];
    if (opts?.companyId) { where.push("ct.company_id = ?"); vals.push(opts.companyId); }
    if (opts?.reviewStatus) { where.push("ct.review_status = ?"); vals.push(opts.reviewStatus); }
    const limit = Math.min(opts?.limit ?? 100, 1000);
    const offset = opts?.offset ?? 0;
    const total = (this.q(`SELECT COUNT(*) AS n FROM contacts ct WHERE ${where.join(" AND ")}`).get(...(vals as any[])) as any).n as number;
    const rows = this.q(
      `SELECT ct.*, c.display_name AS company_name FROM contacts ct
       JOIN companies c ON c.id = ct.company_id
       WHERE ${where.join(" AND ")} ORDER BY ct.created_at DESC LIMIT ? OFFSET ?`,
    ).all(...(vals as any[]), limit, offset) as any[];
    return { total, items: rows.map((r) => ({ ...contactFromRow(r), companyName: r.company_name ?? null })) };
  }

  async setContactReviewStatus(brandId: string, contactIds: string[], status: ContactReviewStatus, actorId: string | null) {
    const stmt = this.q("UPDATE contacts SET review_status = ?, updated_at = ? WHERE brand_id = ? AND id = ?");
    let n = 0;
    for (const id of contactIds) {
      const res = stmt.run(status, now(), brandId, id);
      n += Number(res.changes);
      await this.insertAuditEvent({ actorId, brandId, entity: "contact", entityId: id, action: `review:${status}`, metadata: {} });
    }
    return n;
  }

  // ── provider engine (Phase D, PERMA) ───────────────────────
  async listProviderSettings(): Promise<ProviderSettings[]> {
    const rows = this.q("SELECT * FROM provider_settings ORDER BY priority ASC, provider ASC").all() as any[];
    return rows.map(providerSettingsFromRow);
  }

  async updateProviderSettings(provider: string, patch: ProviderSettingsPatch): Promise<ProviderSettings | null> {
    const map: Record<string, string> = {
      enabled: "enabled", costPerCallCents: "cost_per_call_cents",
      monthlyLimitCents: "monthly_limit_cents", dailyCallLimit: "daily_call_limit",
      priority: "priority", notes: "notes",
    };
    const fields: string[] = [];
    const vals: unknown[] = [];
    for (const [k, col] of Object.entries(map)) {
      if (!(k in patch)) continue;
      fields.push(`${col} = ?`);
      const v = (patch as any)[k];
      vals.push(k === "enabled" ? (v ? 1 : 0) : v);
    }
    if (fields.length === 0) {
      const r0 = this.q("SELECT * FROM provider_settings WHERE provider = ?").get(provider) as any;
      return r0 ? providerSettingsFromRow(r0) : null;
    }
    fields.push("updated_at = ?");
    vals.push(now(), provider);
    this.q(`UPDATE provider_settings SET ${fields.join(", ")} WHERE provider = ?`).run(...(vals as any[]));
    const r = this.q("SELECT * FROM provider_settings WHERE provider = ?").get(provider) as any;
    return r ? providerSettingsFromRow(r) : null;
  }

  async getBudgetSettings(): Promise<BudgetSettings> {
    this.q("INSERT OR IGNORE INTO budget_settings (id) VALUES (1)").run();
    const r = this.q("SELECT * FROM budget_settings WHERE id = 1").get() as any;
    return {
      freeOnly: !!r.free_only, monthlyBudgetCents: r.monthly_budget_cents,
      dailyCallLimit: r.daily_call_limit ?? null, updatedBy: r.updated_by ?? null, updatedAt: r.updated_at,
    };
  }

  async updateBudgetSettings(
    patch: Partial<Pick<BudgetSettings, "freeOnly" | "monthlyBudgetCents" | "dailyCallLimit">>,
    actorId: string | null,
  ): Promise<BudgetSettings> {
    await this.getBudgetSettings(); // ensure singleton row exists
    const map: Record<string, string> = {
      freeOnly: "free_only", monthlyBudgetCents: "monthly_budget_cents", dailyCallLimit: "daily_call_limit",
    };
    const fields: string[] = [];
    const vals: unknown[] = [];
    for (const [k, col] of Object.entries(map)) {
      if (!(k in patch)) continue;
      fields.push(`${col} = ?`);
      const v = (patch as any)[k];
      vals.push(k === "freeOnly" ? (v ? 1 : 0) : v);
    }
    fields.push("updated_by = ?", "updated_at = ?");
    vals.push(actorId, now());
    this.q(`UPDATE budget_settings SET ${fields.join(", ")} WHERE id = 1`).run(...(vals as any[]));
    return this.getBudgetSettings();
  }

  async recordProviderAttempt(a: NewProviderAttempt): Promise<void> {
    this.q(
      `INSERT INTO provider_attempts (id, brand_id, company_id, provider, operation, status,
        error, calls, cost_cents, results, duration_ms, detail)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    ).run(uuid(), a.brandId, a.companyId, a.provider, a.operation, a.status,
      a.error, a.calls, a.costCents, a.results, a.durationMs, JSON.stringify(a.detail ?? {}));
  }

  async listProviderAttempts(brandId: string, opts?: { provider?: string; limit?: number; offset?: number }) {
    const where = ["brand_id = ?"];
    const vals: unknown[] = [brandId];
    if (opts?.provider) { where.push("provider = ?"); vals.push(opts.provider); }
    const limit = Math.min(opts?.limit ?? 100, 1000);
    const offset = opts?.offset ?? 0;
    const total = (this.q(`SELECT COUNT(*) AS n FROM provider_attempts WHERE ${where.join(" AND ")}`).get(...(vals as any[])) as any).n as number;
    const rows = this.q(
      `SELECT * FROM provider_attempts WHERE ${where.join(" AND ")}
       ORDER BY created_at DESC LIMIT ? OFFSET ?`,
    ).all(...(vals as any[]), limit, offset) as any[];
    return { total, items: rows.map(attemptFromRow) };
  }

  async sumAiUsageByFeature(brandId: string, sinceIso: string) {
    const rows = this.q(
      `SELECT
         json_extract(detail, '$.feature') AS feature,
         COUNT(*) AS calls,
         SUM(COALESCE(json_extract(detail, '$.inputTokens'), 0)) AS input_tokens,
         SUM(COALESCE(json_extract(detail, '$.outputTokens'), 0)) AS output_tokens
       FROM provider_attempts
       WHERE brand_id = ? AND operation = 'ai_completion' AND created_at >= ?
         AND json_extract(detail, '$.feature') IS NOT NULL
       GROUP BY feature`,
    ).all(brandId, sinceIso) as any[];
    return rows.map((r) => ({
      feature: r.feature as string, calls: r.calls as number,
      inputTokens: r.input_tokens as number, outputTokens: r.output_tokens as number,
    }));
  }

  async getProviderPerformance(brandId: string): Promise<ProviderPerformance[]> {
    const attempts = this.q(
      `SELECT provider,
         COUNT(*) AS attempts,
         SUM(CASE WHEN status = 'success' THEN 1 ELSE 0 END) AS successes,
         SUM(CASE WHEN status = 'failed' THEN 1 ELSE 0 END) AS failures,
         SUM(results) AS results,
         SUM(cost_cents) AS cost_cents
       FROM provider_attempts WHERE brand_id = ? GROUP BY provider`,
    ).all(brandId) as any[];
    const discovered = this.q(
      `SELECT COALESCE(ct.discovered_by, s.provider) AS provider, COUNT(*) AS n,
         SUM(CASE WHEN ct.review_status = 'approved' THEN 1 ELSE 0 END) AS approved,
         SUM(CASE WHEN ct.email_status = 'verified' THEN 1 ELSE 0 END) AS verified
       FROM contacts ct LEFT JOIN sources s ON s.id = ct.source_id
       WHERE ct.brand_id = ? GROUP BY COALESCE(ct.discovered_by, s.provider)`,
    ).all(brandId) as any[];
    const contactStats = new Map(discovered.map((d) => [d.provider as string, d]));
    const providers = new Set<string>([...attempts.map((a) => a.provider as string), ...contactStats.keys()]);
    const out: ProviderPerformance[] = [];
    for (const p of providers) {
      const a = attempts.find((x) => x.provider === p);
      const c = contactStats.get(p);
      const att = Number(a?.attempts ?? 0);
      const found = Number(c?.n ?? 0);
      const approved = Number(c?.approved ?? 0);
      const cost = Number(a?.cost_cents ?? 0);
      out.push({
        provider: p,
        attempts: att,
        successes: Number(a?.successes ?? 0),
        failures: Number(a?.failures ?? 0),
        results: Number(a?.results ?? 0),
        costCents: cost,
        contactsDiscovered: found,
        contactsApproved: approved,
        emailsVerified: Number(c?.verified ?? 0),
        successRate: att > 0 ? Number(a?.successes ?? 0) / att : null,
        approvalRate: found > 0 ? approved / found : null,
        costPerApprovedContactCents: approved > 0 ? Math.round(cost / approved) : null,
      });
    }
    return out.sort((x, y) => x.provider.localeCompare(y.provider));
  }

  async getMonthlySpendCents(provider?: string): Promise<number> {
    const sql = provider
      ? `SELECT COALESCE(SUM(cost_cents), 0) AS n FROM provider_attempts
         WHERE provider = ? AND created_at >= strftime('%Y-%m-01T00:00:00.000Z', 'now')`
      : `SELECT COALESCE(SUM(cost_cents), 0) AS n FROM provider_attempts
         WHERE created_at >= strftime('%Y-%m-01T00:00:00.000Z', 'now')`;
    const r = (provider ? this.q(sql).get(provider) : this.q(sql).get()) as any;
    return Number(r.n);
  }

  async getDailyCalls(provider?: string): Promise<number> {
    const sql = provider
      ? `SELECT COALESCE(SUM(calls), 0) AS n FROM provider_attempts
         WHERE provider = ? AND created_at >= strftime('%Y-%m-%dT00:00:00.000Z', 'now')`
      : `SELECT COALESCE(SUM(calls), 0) AS n FROM provider_attempts
         WHERE created_at >= strftime('%Y-%m-%dT00:00:00.000Z', 'now')`;
    const r = (provider ? this.q(sql).get(provider) : this.q(sql).get()) as any;
    return Number(r.n);
  }

  async findContactByEmail(brandId: string, email: string): Promise<Contact | null> {
    const r = this.q(
      "SELECT * FROM contacts WHERE brand_id = ? AND lower(email) = lower(?) LIMIT 1",
    ).get(brandId, email) as any;
    return r ? contactFromRow(r) : null;
  }

  async hasRecentAttempt(brandId: string, provider: string, companyId: string, operation: string, withinDays: number): Promise<boolean> {
    const r = this.q(
      `SELECT 1 AS x FROM provider_attempts
       WHERE brand_id = ? AND provider = ? AND company_id = ? AND operation = ? AND status = 'success'
         AND created_at >= strftime('%Y-%m-%dT%H:%M:%fZ', 'now', ?)
       LIMIT 1`,
    ).get(brandId, provider, companyId, operation, `-${withinDays} days`) as any;
    return !!r;
  }

  async listEnrichmentCandidates(brandId: string, opts?: { limit?: number; cooldownDays?: number }): Promise<EnrichmentCandidate[]> {
    const limit = Math.min(opts?.limit ?? 10, 100);
    const cooldownDays = opts?.cooldownDays ?? 7;
    const rows = this.q(
      `SELECT c.id AS company_id, c.display_name, c.normalized_domain, c.website
       FROM brand_companies bc JOIN companies c ON c.id = bc.company_id
       WHERE bc.brand_id = ? AND bc.status != 'rejected'
         AND (c.normalized_domain IS NOT NULL OR c.website IS NOT NULL)
         AND NOT EXISTS (
           SELECT 1 FROM provider_attempts pa
           WHERE pa.brand_id = bc.brand_id AND pa.company_id = c.id
             AND pa.operation = 'contact_discovery' AND pa.status = 'success'
             AND pa.created_at >= strftime('%Y-%m-%dT%H:%M:%fZ', 'now', ?)
         )
       ORDER BY bc.fit_score DESC NULLS LAST, c.created_at ASC
       LIMIT ?`,
    ).all(brandId, `-${cooldownDays} days`, limit) as any[];
    return rows.map((r) => ({
      companyId: r.company_id, displayName: r.display_name,
      normalizedDomain: r.normalized_domain ?? null, website: r.website ?? null,
    }));
  }

  async applyEmailVerification(brandId: string, contactId: string, result: EmailVerificationResult): Promise<Contact | null> {
    // Email integrity (PERMA §5): verifiedAt is set ONLY on a genuine
    // 'verified' result; accept_all explicitly downgrades certainty.
    const status: EmailStatus = result.status;
    const verifiedAt = result.status === "verified" ? now() : null;
    this.q(
      `UPDATE contacts SET email_status = ?, verification_provider = ?, verified_at = ?, updated_at = ?
       WHERE brand_id = ? AND id = ?`,
    ).run(status, result.provider, verifiedAt, now(), brandId, contactId);
    await this.insertAuditEvent({
      actorId: null, brandId, entity: "contact", entityId: contactId,
      action: `email_verification:${result.status}`,
      metadata: { provider: result.provider, detail: result.detail ?? null },
    });
    return this.getContactById(brandId, contactId);
  }

  // ── qualification scores (Phase C) ─────────────────────────
  async recordQualificationScore(qs: NewQualificationScore): Promise<QualificationScore> {
    const id = uuid();
    this.q(
      `INSERT INTO qualification_scores (id, brand_id, company_id, icp_segment_id, icp_fit,
        product_relevance, buying_intent, contact_quality, evidence_confidence, commercial_potential,
        composite, explanations, model, scoring_version, computed_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    ).run(id, qs.brandId, qs.companyId, qs.icpSegmentId, qs.icpFit, qs.productRelevance,
      qs.buyingIntent, qs.contactQuality, qs.evidenceConfidence, qs.commercialPotential,
      qs.composite, JSON.stringify(qs.explanations ?? {}), qs.model, qs.scoringVersion,
      qs.computedAt ?? now());
    return (await this.getQualificationScoreById(id))!;
  }

  private async getQualificationScoreById(id: string): Promise<QualificationScore | null> {
    const r = this.q("SELECT * FROM qualification_scores WHERE id = ?").get(id) as any;
    return r ? qualificationFromRow(r) : null;
  }

  async getLatestQualificationScore(brandId: string, companyId: string): Promise<QualificationScore | null> {
    const r = this.q(
      `SELECT * FROM qualification_scores WHERE brand_id = ? AND company_id = ?
       ORDER BY computed_at DESC LIMIT 1`,
    ).get(brandId, companyId) as any;
    return r ? qualificationFromRow(r) : null;
  }

  async listQualificationScores(brandId: string, companyId: string, limit = 50): Promise<QualificationScore[]> {
    const rows = this.q(
      `SELECT * FROM qualification_scores WHERE brand_id = ? AND company_id = ?
       ORDER BY computed_at DESC LIMIT ?`,
    ).all(brandId, companyId, Math.min(limit, 500)) as any[];
    return rows.map(qualificationFromRow);
  }

  // ── tenders (Phase E) ──────────────────────────────────────
  async upsertTender(t: NewTender): Promise<{ tender: Tender; created: boolean }> {
    // Identity: (portal, portal_tender_id), then (portal, ref, entity).
    let existing = this.q(
      "SELECT * FROM tenders WHERE portal = ? AND portal_tender_id = ?",
    ).get(t.portal, t.portalTenderId) as any;
    if (!existing && t.tenderRef) {
      existing = this.q(
        "SELECT * FROM tenders WHERE portal = ? AND trim(tender_ref) = trim(?) AND trim(procuring_entity) = trim(?)",
      ).get(t.portal, t.tenderRef, t.procuringEntity) as any;
    }
    if (!existing) {
      const id = uuid();
      this.q(
        `INSERT INTO tenders (id, portal, portal_tender_id, tender_ref, ocid, title, description,
          procuring_entity, company_id, country_code, province, category, procurement_type, status,
          published_at, closing_at, estimated_value, currency, tender_url,
          contact_name, contact_email, contact_phone, raw)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      ).run(id, t.portal, t.portalTenderId, t.tenderRef, t.ocid, t.title, t.description,
        t.procuringEntity, t.companyId, t.countryCode, t.province, t.category, t.procurementType,
        t.status, t.publishedAt, t.closingAt, t.estimatedValue, t.currency, t.tenderUrl,
        t.contactName, t.contactEmail, t.contactPhone, JSON.stringify({}));
      return { tender: (await this.getTenderById(id))!, created: true };
    }
    // Refresh: record lifecycle changes in tender_events, then update.
    const tracked: [string, string | null, string | null][] = [
      ["status", existing.status, t.status],
      ["closing_at", existing.closing_at, t.closingAt],
      ["published_at", existing.published_at, t.publishedAt],
    ];
    for (const [field, oldV, newV] of tracked) {
      if ((oldV ?? null) !== (newV ?? null) && newV != null) {
        this.q(
          "INSERT INTO tender_events (id, tender_id, field, old_value, new_value) VALUES (?, ?, ?, ?, ?)",
        ).run(uuid(), existing.id, field, oldV ?? null, newV);
      }
    }
    this.q(
      `UPDATE tenders SET tender_ref = ?, ocid = ?, title = ?, description = ?, company_id = ?,
        country_code = ?, province = ?, category = ?, procurement_type = ?, status = ?,
        published_at = ?, closing_at = ?, estimated_value = ?, currency = ?, tender_url = ?,
        contact_name = ?, contact_email = ?, contact_phone = ?, last_seen_at = ?, updated_at = ?
       WHERE id = ?`,
    ).run(t.tenderRef, t.ocid, t.title, t.description, t.companyId, t.countryCode, t.province,
      t.category, t.procurementType, t.status, t.publishedAt, t.closingAt, t.estimatedValue,
      t.currency, t.tenderUrl, t.contactName, t.contactEmail, t.contactPhone, now(), now(), existing.id);
    return { tender: (await this.getTenderById(existing.id))!, created: false };
  }

  private async getTenderById(id: string): Promise<Tender | null> {
    const r = this.q("SELECT * FROM tenders WHERE id = ?").get(id) as any;
    return r ? tenderFromRow(r) : null;
  }

  async insertTenderDocument(d: { tenderId: string; fileName: string | null; url: string }): Promise<void> {
    this.q(
      "INSERT OR IGNORE INTO tender_documents (id, tender_id, file_name, url) VALUES (?, ?, ?, ?)",
    ).run(uuid(), d.tenderId, d.fileName, d.url);
  }

  async upsertTenderRelevance(r: NewTenderRelevance): Promise<TenderBrandRelevance> {
    const existing = this.q(
      "SELECT * FROM tender_brand_relevance WHERE tender_id = ? AND brand_id = ?",
    ).get(r.tenderId, r.brandId) as any;
    if (existing) {
      this.q(
        `UPDATE tender_brand_relevance SET matched_categories = ?, matched_keywords = ?,
          relevance = ?, explanation = ?, updated_at = ? WHERE id = ?`,
      ).run(JSON.stringify(r.matchedCategories), JSON.stringify(r.matchedKeywords),
        r.relevance, r.explanation, now(), existing.id);
      return tenderRelevanceFromRow(this.q("SELECT * FROM tender_brand_relevance WHERE id = ?").get(existing.id));
    }
    const id = uuid();
    this.q(
      `INSERT INTO tender_brand_relevance (id, tender_id, brand_id, matched_categories, matched_keywords,
        relevance, explanation, status) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
    ).run(id, r.tenderId, r.brandId, JSON.stringify(r.matchedCategories),
      JSON.stringify(r.matchedKeywords), r.relevance, r.explanation, r.status ?? "new");
    return tenderRelevanceFromRow(this.q("SELECT * FROM tender_brand_relevance WHERE id = ?").get(id));
  }

  async setTenderRelevanceStatus(brandId: string, relevanceId: string, status: TenderRelevanceStatus): Promise<void> {
    this.q(
      "UPDATE tender_brand_relevance SET status = ?, updated_at = ? WHERE id = ? AND brand_id = ?",
    ).run(status, now(), relevanceId, brandId);
  }

  async listTenders(opts: TenderListQuery): Promise<{ items: TenderListItem[]; total: number }> {
    const where: string[] = [];
    const params: (string | number)[] = [];
    if (opts.brandId) {
      where.push("br.brand_id = ?"); params.push(opts.brandId);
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
      where.push("br.relevance IS NOT NULL");
    }
    if (opts.status) { where.push("t.status = ?"); params.push(opts.status); }
    if (opts.relevanceStatus) { where.push("br.status = ?"); params.push(opts.relevanceStatus); }
    if (opts.minRelevance) {
      const order = { low: 1, medium: 2, high: 3 } as const;
      where.push(`CASE br.relevance WHEN 'high' THEN 3 WHEN 'medium' THEN 2 WHEN 'low' THEN 1 ELSE 0 END >= ${order[opts.minRelevance]}`);
    }
    if (opts.countryCode) { where.push("t.country_code = ?"); params.push(opts.countryCode); }
    if (opts.category) { where.push("(t.category LIKE ? OR t.title LIKE ?)"); params.push(`%${opts.category}%`, `%${opts.category}%`); }
    if (opts.publishedAfter) { where.push("t.published_at >= ?"); params.push(opts.publishedAfter); }
    if (opts.closingBefore) { where.push("t.closing_at <= ?"); params.push(opts.closingBefore); }
    if (opts.closingAfter) { where.push("t.closing_at >= ?"); params.push(opts.closingAfter); }
    const join = opts.brandId || opts.relevanceStatus || opts.minRelevance
      ? "JOIN tender_brand_relevance br ON br.tender_id = t.id"
      : "LEFT JOIN tender_brand_relevance br ON br.tender_id = t.id AND 1 = 0";
    const whereSql = where.length ? `WHERE ${where.join(" AND ")}` : "";
    const limit = Math.min(opts.limit ?? 50, 500);
    const offset = opts.offset ?? 0;
    const countRow = this.q(`SELECT COUNT(*) AS n FROM tenders t ${join} ${whereSql}`).get(...params) as any;
    const rows = this.q(
      `SELECT t.*, br.id AS br_id, br.brand_id AS br_brand_id, br.matched_categories AS br_matched_categories,
              br.matched_keywords AS br_matched_keywords, br.relevance AS br_relevance,
              br.explanation AS br_explanation, br.status AS br_status,
              br.created_at AS br_created_at, br.updated_at AS br_updated_at
       FROM tenders t ${join} ${whereSql}
       ORDER BY t.closing_at ASC NULLS LAST, t.published_at DESC NULLS LAST
       LIMIT ? OFFSET ?`,
    ).all(...params, limit, offset) as any[];
    const items: TenderListItem[] = [];
    for (const r of rows) {
      const docs = this.q("SELECT * FROM tender_documents WHERE tender_id = ?").all(r.id) as any[];
      const company = r.company_id
        ? (this.q("SELECT display_name FROM companies WHERE id = ?").get(r.company_id) as any)
        : null;
      items.push({
        ...tenderFromRow(r),
        documents: docs.map(tenderDocFromRow),
        relevance: r.br_id ? tenderRelevanceFromRow({
          id: r.br_id, tender_id: r.id, brand_id: r.br_brand_id,
          matched_categories: r.br_matched_categories, matched_keywords: r.br_matched_keywords,
          relevance: r.br_relevance, explanation: r.br_explanation, status: r.br_status,
          created_at: r.br_created_at, updated_at: r.br_updated_at,
        }) : null,
        companyName: company?.display_name ?? null,
      });
    }
    return { items, total: Number(countRow?.n ?? 0) };
  }

  async findSourceByUrl(url: string): Promise<Source | null> {
    const r = this.q("SELECT * FROM sources WHERE source_url = ?").get(url) as any;
    return r ? sourceFromRow(r) : null;
  }

  // ── supplier registration (Phase F) ────────────────────────

  async upsertRegistrationOpportunity(o: NewSupplierRegistrationOpportunity) {
    const existing = this.q(
      "SELECT * FROM supplier_registration_opportunities WHERE country_code = ? AND institution = ? AND supplier_category = ?",
    ).get(o.countryCode, o.institution, o.supplierCategory) as any;
    const watched: [keyof NewSupplierRegistrationOpportunity, string][] = [
      ["eligibilityClass", "eligibility_class"], ["registrationModel", "registration_model"],
      ["closesAt", "closes_at"], ["verificationStatus", "verification_status"],
    ];
    if (existing) {
      // Evidence fields are never cleared by a null incoming value.
      const sourceId = o.sourceId ?? existing.source_id;
      const lastCheckedAt = o.lastCheckedAt ?? existing.last_checked_at;
      this.q(
        `UPDATE supplier_registration_opportunities SET
          region = ?, jurisdiction = ?, portal_name = ?, registration_url = ?, instructions_url = ?,
          commodity_codes = ?, eligibility_class = ?, accepted_supplier_countries = ?,
          local_incorporation_required = ?, local_representative_required = ?,
          local_tax_registration_required = ?, international_bank_accepted = ?, local_language_required = ?,
          required_certifications = ?, registration_fee_amount = ?, registration_fee_currency = ?,
          registration_duration = ?, renewal_notes = ?, registration_model = ?, opens_at = ?, closes_at = ?,
          source_id = ?, verification_status = ?, last_checked_at = ?, updated_at = ?
        WHERE id = ?`,
      ).run(o.region, o.jurisdiction, o.portalName, o.registrationUrl, o.instructionsUrl,
        JSON.stringify(o.commodityCodes), o.eligibilityClass,
        o.acceptedSupplierCountries === null ? null : JSON.stringify(o.acceptedSupplierCountries),
        boolInt(o.localIncorporationRequired), boolInt(o.localRepresentativeRequired),
        boolInt(o.localTaxRegistrationRequired), boolInt(o.internationalBankAccepted), boolInt(o.localLanguageRequired),
        JSON.stringify(o.requiredCertifications), o.registrationFeeAmount, o.registrationFeeCurrency,
        o.registrationDuration, o.renewalNotes, o.registrationModel, o.opensAt, o.closesAt,
        sourceId, o.verificationStatus, lastCheckedAt, now(), existing.id);
      // Lifecycle events for watched fields.
      for (const [key, col] of watched) {
        const oldV = existing[col] === null || existing[col] === undefined ? null : String(existing[col]);
        const newRaw = o[key] as unknown;
        const newV = newRaw === null || newRaw === undefined ? null : String(newRaw);
        if (oldV !== newV) {
          this.q(
            "INSERT INTO supplier_registration_events (id, opportunity_id, brand_id, field, old_value, new_value) VALUES (?, ?, NULL, ?, ?, ?)",
          ).run(uuid(), existing.id, col, oldV, newV);
        }
      }
      const row = this.q("SELECT * FROM supplier_registration_opportunities WHERE id = ?").get(existing.id);
      return { opportunity: sroFromRow(row), created: false };
    }
    const id = uuid();
    this.q(
      `INSERT INTO supplier_registration_opportunities (
        id, country_code, region, jurisdiction, institution, portal_name, registration_url, instructions_url,
        supplier_category, commodity_codes, eligibility_class, accepted_supplier_countries,
        local_incorporation_required, local_representative_required, local_tax_registration_required,
        international_bank_accepted, local_language_required, required_certifications,
        registration_fee_amount, registration_fee_currency, registration_duration, renewal_notes,
        registration_model, opens_at, closes_at, source_id, verification_status, last_checked_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    ).run(id, o.countryCode, o.region, o.jurisdiction, o.institution, o.portalName, o.registrationUrl,
      o.instructionsUrl, o.supplierCategory, JSON.stringify(o.commodityCodes), o.eligibilityClass,
      o.acceptedSupplierCountries === null ? null : JSON.stringify(o.acceptedSupplierCountries),
      boolInt(o.localIncorporationRequired), boolInt(o.localRepresentativeRequired),
      boolInt(o.localTaxRegistrationRequired), boolInt(o.internationalBankAccepted), boolInt(o.localLanguageRequired),
      JSON.stringify(o.requiredCertifications), o.registrationFeeAmount, o.registrationFeeCurrency,
      o.registrationDuration, o.renewalNotes, o.registrationModel, o.opensAt, o.closesAt,
      o.sourceId, o.verificationStatus, o.lastCheckedAt);
    const row = this.q("SELECT * FROM supplier_registration_opportunities WHERE id = ?").get(id);
    return { opportunity: sroFromRow(row), created: true };
  }

  async upsertRegistrationRequirement(r: NewSupplierRegistrationRequirement) {
    const existing = this.q(
      "SELECT * FROM supplier_registration_requirements WHERE opportunity_id = ? AND name = ?",
    ).get(r.opportunityId, r.name) as any;
    if (existing) {
      this.q(
        "UPDATE supplier_registration_requirements SET requirement_type = ?, mandatory = ?, applies_to = ?, notes = ? WHERE id = ?",
      ).run(r.requirementType, r.mandatory ? 1 : 0, JSON.stringify(r.appliesTo), r.notes, existing.id);
      return srrFromRow(this.q("SELECT * FROM supplier_registration_requirements WHERE id = ?").get(existing.id));
    }
    const id = uuid();
    this.q(
      "INSERT INTO supplier_registration_requirements (id, opportunity_id, requirement_type, name, mandatory, applies_to, notes) VALUES (?, ?, ?, ?, ?, ?, ?)",
    ).run(id, r.opportunityId, r.requirementType, r.name, r.mandatory ? 1 : 0, JSON.stringify(r.appliesTo), r.notes);
    return srrFromRow(this.q("SELECT * FROM supplier_registration_requirements WHERE id = ?").get(id));
  }

  async upsertRegistrationRelevance(r: NewSupplierRegistrationRelevance) {
    // FIX-1 pattern: human review status is written only on insert.
    const existing = this.q(
      "SELECT * FROM supplier_registration_brand_relevance WHERE opportunity_id = ? AND brand_id = ?",
    ).get(r.opportunityId, r.brandId) as any;
    if (existing) {
      this.q(
        "UPDATE supplier_registration_brand_relevance SET matched_categories = ?, relevance = ?, explanation = ?, updated_at = ? WHERE id = ?",
      ).run(JSON.stringify(r.matchedCategories), r.relevance, r.explanation, now(), existing.id);
      return srbrFromRow(this.q("SELECT * FROM supplier_registration_brand_relevance WHERE id = ?").get(existing.id));
    }
    const id = uuid();
    this.q(
      "INSERT INTO supplier_registration_brand_relevance (id, opportunity_id, brand_id, matched_categories, relevance, explanation, status) VALUES (?, ?, ?, ?, ?, ?, ?)",
    ).run(id, r.opportunityId, r.brandId, JSON.stringify(r.matchedCategories), r.relevance, r.explanation, r.status ?? "new");
    return srbrFromRow(this.q("SELECT * FROM supplier_registration_brand_relevance WHERE id = ?").get(id));
  }

  async setRegistrationRelevanceStatus(brandId: string, relevanceId: string, status: TenderRelevanceStatus) {
    this.q(
      "UPDATE supplier_registration_brand_relevance SET status = ?, updated_at = ? WHERE id = ? AND brand_id = ?",
    ).run(status, now(), relevanceId, brandId);
  }

  async upsertSupplierDocument(d: NewSupplierDocument) {
    const existing = this.q(
      "SELECT * FROM supplier_document_library WHERE brand_id = ? AND category = ? AND name = ?",
    ).get(d.brandId, d.category, d.name) as any;
    if (existing) {
      // verificationStatus is a human/verification state — preserved on update.
      this.q(
        "UPDATE supplier_document_library SET storage_path = ?, issued_at = ?, expires_at = ?, uploaded_by = ?, updated_at = ? WHERE id = ?",
      ).run(d.storagePath, d.issuedAt, d.expiresAt, d.uploadedBy, now(), existing.id);
      return { document: sdlFromRow(this.q("SELECT * FROM supplier_document_library WHERE id = ?").get(existing.id)), created: false };
    }
    const id = uuid();
    this.q(
      "INSERT INTO supplier_document_library (id, brand_id, category, name, storage_path, issued_at, expires_at, verification_status, uploaded_by) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)",
    ).run(id, d.brandId, d.category, d.name, d.storagePath, d.issuedAt, d.expiresAt, d.verificationStatus ?? "uploaded", d.uploadedBy);
    return { document: sdlFromRow(this.q("SELECT * FROM supplier_document_library WHERE id = ?").get(id)), created: true };
  }

  async listSupplierDocuments(brandId: string, opts?: { expiringWithinDays?: number }) {
    let sql = "SELECT * FROM supplier_document_library WHERE brand_id = ?";
    const params: (string | number)[] = [brandId];
    if (opts?.expiringWithinDays !== undefined) {
      sql += " AND expires_at IS NOT NULL AND expires_at <= ?";
      params.push(new Date(Date.now() + opts.expiringWithinDays * 86400000).toISOString().slice(0, 10));
    }
    sql += " ORDER BY expires_at IS NULL, expires_at ASC, name ASC";
    return (this.q(sql).all(...params) as any[]).map(sdlFromRow);
  }

  async upsertRegistrationApplication(a: NewSupplierRegistrationApplication) {
    const existing = this.q(
      "SELECT * FROM supplier_registration_applications WHERE brand_id = ? AND opportunity_id = ?",
    ).get(a.brandId, a.opportunityId) as any;
    if (existing) {
      // Eligibility data refreshes; status + human_decision_at are human decisions — preserved.
      this.q(
        "UPDATE supplier_registration_applications SET eligibility_status = ?, missing_requirements = ?, blocking_requirements = ?, next_action = ?, updated_at = ? WHERE id = ?",
      ).run(a.eligibilityStatus, JSON.stringify(a.missingRequirements), JSON.stringify(a.blockingRequirements),
        a.nextAction, now(), existing.id);
      return { application: sraFromRow(this.q("SELECT * FROM supplier_registration_applications WHERE id = ?").get(existing.id)), created: false };
    }
    const id = uuid();
    this.q(
      `INSERT INTO supplier_registration_applications (id, brand_id, opportunity_id, status, eligibility_status,
        missing_requirements, blocking_requirements, next_action, human_decision_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    ).run(id, a.brandId, a.opportunityId, a.status ?? "researching", a.eligibilityStatus,
      JSON.stringify(a.missingRequirements), JSON.stringify(a.blockingRequirements), a.nextAction, a.humanDecisionAt);
    return { application: sraFromRow(this.q("SELECT * FROM supplier_registration_applications WHERE id = ?").get(id)), created: true };
  }

  async setApplicationStatus(brandId: string, applicationId: string, status: RegistrationApplicationStatus) {
    const existing = this.q("SELECT * FROM supplier_registration_applications WHERE id = ? AND brand_id = ?").get(applicationId, brandId) as any;
    if (!existing) throw new Error("application not found for brand");
    this.q(
      "UPDATE supplier_registration_applications SET status = ?, human_decision_at = ?, updated_at = ? WHERE id = ?",
    ).run(status, now(), now(), applicationId);
    this.q(
      "INSERT INTO supplier_registration_events (id, opportunity_id, application_id, brand_id, field, old_value, new_value) VALUES (?, NULL, ?, ?, ?, ?, ?)",
    ).run(uuid(), applicationId, brandId, "status", existing.status, status);
  }

  async listRegistrationOpportunities(q: RegistrationListQuery) {
    const where: string[] = [];
    const params: (string | number)[] = [];
    if (q.brandId) {
      where.push("br.brand_id = ?");
      params.push(q.brandId);
      // Mirrors the listTenders fix (Phase 4M): a relevance row is kept for
      // every opportunity ever checked against a brand's profile, including
      // non-matches, so without this a brand's list silently included every
      // opportunity it was ever checked against regardless of match.
      where.push("br.relevance IS NOT NULL");
    }
    if (q.region) { where.push("o.region = ?"); params.push(q.region); }
    if (q.countryCode) { where.push("o.country_code = ?"); params.push(q.countryCode); }
    if (q.eligibilityClass) { where.push("o.eligibility_class = ?"); params.push(q.eligibilityClass); }
    if (q.registrationModel) { where.push("o.registration_model = ?"); params.push(q.registrationModel); }
    if (q.relevanceStatus) { where.push("br.status = ?"); params.push(q.relevanceStatus); }
    if (q.minRelevance) { where.push("br.relevance = ?"); params.push(q.minRelevance); }
    if (q.closingBefore) { where.push("o.closes_at IS NOT NULL AND o.closes_at <= ?"); params.push(q.closingBefore); }
    const join = q.brandId || q.relevanceStatus || q.minRelevance
      ? "JOIN supplier_registration_brand_relevance br ON br.opportunity_id = o.id"
      : "LEFT JOIN supplier_registration_brand_relevance br ON br.opportunity_id = o.id AND 1=0";
    const whereSql = where.length ? `WHERE ${where.join(" AND ")}` : "";
    const total = (this.q(
      `SELECT COUNT(*) AS n FROM supplier_registration_opportunities o ${join} ${whereSql}`,
    ).get(...params) as any).n as number;
    const limit = q.limit ?? 50;
    const offset = q.offset ?? 0;
    const rows = this.q(
      `SELECT o.*, br.id AS br_id, br.brand_id AS br_brand_id, br.matched_categories AS br_matched_categories,
        br.relevance AS br_relevance, br.explanation AS br_explanation, br.status AS br_status,
        br.created_at AS br_created_at, br.updated_at AS br_updated_at
       FROM supplier_registration_opportunities o ${join} ${whereSql}
       ORDER BY o.closes_at IS NULL, o.closes_at ASC, o.institution ASC LIMIT ? OFFSET ?`,
    ).all(...params, limit, offset) as any[];
    const items = rows.map((r) => ({
      ...sroFromRow(r),
      relevance: r.br_id ? srbrFromRow({
        id: r.br_id, opportunity_id: r.id, brand_id: r.br_brand_id,
        matched_categories: r.br_matched_categories, relevance: r.br_relevance,
        explanation: r.br_explanation, status: r.br_status,
        created_at: r.br_created_at, updated_at: r.br_updated_at,
      }) : null,
    }));
    return { items, total };
  }

  async getRegistrationRequirements(opportunityId: string) {
    return (this.q(
      "SELECT * FROM supplier_registration_requirements WHERE opportunity_id = ? ORDER BY mandatory DESC, name ASC",
    ).all(opportunityId) as any[]).map(srrFromRow);
  }

  async upsertDocumentCoverage(cv: Omit<DocumentCoverage, "createdAt" | "updatedAt">) {
    this.q(
      `INSERT INTO application_document_coverage (application_id, requirement_id, document_id, brand_id, coverage)
       VALUES (?, ?, ?, ?, ?)
       ON CONFLICT(application_id, requirement_id) DO UPDATE SET document_id = excluded.document_id, coverage = excluded.coverage, updated_at = ?`,
    ).run(cv.applicationId, cv.requirementId, cv.documentId, cv.brandId, cv.coverage, now());
    return coverageFromRow(this.q(
      "SELECT * FROM application_document_coverage WHERE application_id = ? AND requirement_id = ?",
    ).get(cv.applicationId, cv.requirementId));
  }

  async listDocumentCoverage(applicationId: string) {
    return (this.q(
      "SELECT * FROM application_document_coverage WHERE application_id = ?",
    ).all(applicationId) as any[]).map(coverageFromRow);
  }

  async listRegistrationEvents(opts: { opportunityId?: string; applicationId?: string; brandId?: string; limit?: number }) {
    const where: string[] = [];
    const params: (string | number)[] = [];
    if (opts.opportunityId) { where.push("opportunity_id = ?"); params.push(opts.opportunityId); }
    if (opts.applicationId) { where.push("application_id = ?"); params.push(opts.applicationId); }
    if (opts.brandId) { where.push("(brand_id = ? OR brand_id IS NULL)"); params.push(opts.brandId); }
    const whereSql = where.length ? `WHERE ${where.join(" AND ")}` : "";
    return (this.q(
      `SELECT * FROM supplier_registration_events ${whereSql} ORDER BY created_at DESC LIMIT ?`,
    ).all(...params, opts.limit ?? 100) as any[]).map(sreFromRow);
  }

  // ── Stage 3a: award & buyer intelligence ──────────────────────────────

  async upsertContractAward(a: NewContractAward) {
    const existing = this.q(
      "SELECT * FROM contract_awards WHERE portal = ? AND identity_key = ?",
    ).get(a.portal, a.identityKey) as any;
    if (existing) {
      // Repeat ingestion refreshes mutable fields + last_seen; identity immutable.
      this.q(
        `UPDATE contract_awards SET portal_award_id = ?, notice_ref = ?, tender_id = ?,
          title = ?, institution = ?, country_code = ?, total_value = ?, currency = ?,
          published_at = ?, raw = ?, last_seen_at = ?, updated_at = ?
        WHERE id = ?`,
      ).run(a.portalAwardId, a.noticeRef, a.tenderId, a.title, a.institution, a.countryCode,
        a.totalValue, a.currency, a.publishedAt, JSON.stringify(a.raw), now(), now(), existing.id);
      const row = this.q("SELECT * FROM contract_awards WHERE id = ?").get(existing.id);
      return { award: awardFromRow(row), created: false };
    }
    const id = uuid();
    this.q(
      `INSERT INTO contract_awards (id, portal, identity_key, portal_award_id, notice_ref,
        tender_id, title, institution, country_code, total_value, currency, published_at,
        source_id, raw)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    ).run(id, a.portal, a.identityKey, a.portalAwardId, a.noticeRef, a.tenderId, a.title,
      a.institution, a.countryCode, a.totalValue, a.currency, a.publishedAt, a.sourceId,
      JSON.stringify(a.raw));
    const row = this.q("SELECT * FROM contract_awards WHERE id = ?").get(id);
    return { award: awardFromRow(row), created: true };
  }

  async listContractAwards(opts?: { tenderId?: string; limit?: number; offset?: number }) {
    const where = opts?.tenderId ? "WHERE tender_id = ?" : "";
    const params: (string | number)[] = opts?.tenderId ? [opts.tenderId] : [];
    return (this.q(
      `SELECT * FROM contract_awards ${where} ORDER BY published_at DESC NULLS LAST, created_at DESC LIMIT ? OFFSET ?`,
    ).all(...params, opts?.limit ?? 100, opts?.offset ?? 0) as any[]).map(awardFromRow);
  }

  async upsertAwardLot(l: NewAwardLot) {
    const existing = this.q(
      "SELECT * FROM award_lots WHERE award_id = ? AND lot_key = ?",
    ).get(l.awardId, l.lotKey) as any;
    if (existing) {
      // Winner resolution is never undone by ingestion (only resolveAwardWinner changes it).
      this.q(
        `UPDATE award_lots SET lot_number = ?, title = ?, scope = ?, winner_name_raw = ?,
          lot_value = ?, currency = ?, contract_duration = ?, awarded_at = ?, source_id = ?, updated_at = ?
        WHERE id = ?`,
      ).run(l.lotNumber, l.title, l.scope, l.winnerNameRaw, l.lotValue, l.currency,
        l.contractDuration, l.awardedAt, l.sourceId, now(), existing.id);
      const row = this.q("SELECT * FROM award_lots WHERE id = ?").get(existing.id);
      return { lot: lotFromRow(row), created: false };
    }
    const id = uuid();
    this.q(
      `INSERT INTO award_lots (id, award_id, lot_key, lot_number, title, scope,
        winner_company_id, winner_resolved_at, winner_name_raw, lot_value, currency, contract_duration,
        awarded_at, source_id)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    ).run(id, l.awardId, l.lotKey, l.lotNumber, l.title, l.scope, l.winnerCompanyId,
      l.winnerCompanyId ? now() : null,
      l.winnerNameRaw, l.lotValue, l.currency, l.contractDuration, l.awardedAt, l.sourceId);
    const row = this.q("SELECT * FROM award_lots WHERE id = ?").get(id);
    return { lot: lotFromRow(row), created: true };
  }

  async listAwardLots(opts?: { awardId?: string; unresolvedOnly?: boolean; winnerCompanyId?: string; limit?: number }) {
    const where: string[] = [];
    const params: (string | number)[] = [];
    if (opts?.awardId) { where.push("award_id = ?"); params.push(opts.awardId); }
    if (opts?.winnerCompanyId) { where.push("winner_company_id = ?"); params.push(opts.winnerCompanyId); }
    if (opts?.unresolvedOnly) { where.push("winner_company_id IS NULL"); }
    const whereSql = where.length ? `WHERE ${where.join(" AND ")}` : "";
    return (this.q(
      `SELECT * FROM award_lots ${whereSql} ORDER BY created_at DESC LIMIT ?`,
    ).all(...params, opts?.limit ?? 200) as any[]).map(lotFromRow);
  }

  async resolveAwardWinner(lotId: string, companyId: string | null) {
    this.q(
      "UPDATE award_lots SET winner_company_id = ?, winner_resolved_at = ?, updated_at = ? WHERE id = ?",
    ).run(companyId, companyId ? now() : null, now(), lotId);
  }

  async upsertCompanyRole(r: { companyId: string; role: CompanyRole; sourceId: string }) {
    const existing = this.q(
      "SELECT * FROM company_roles WHERE company_id = ? AND role = ? AND source_id = ?",
    ).get(r.companyId, r.role, r.sourceId) as any;
    if (existing) return roleFromRow(existing);
    const id = uuid();
    this.q(
      "INSERT INTO company_roles (id, company_id, role, source_id) VALUES (?, ?, ?, ?)",
    ).run(id, r.companyId, r.role, r.sourceId);
    return roleFromRow(this.q("SELECT * FROM company_roles WHERE id = ?").get(id));
  }

  async listCompanyRoles(companyId: string) {
    return (this.q(
      "SELECT * FROM company_roles WHERE company_id = ? ORDER BY created_at DESC",
    ).all(companyId) as any[]).map(roleFromRow);
  }

  async listProductCategories(activeOnly = true) {
    const rows = this.q(
      `SELECT * FROM product_categories ${activeOnly ? "WHERE active = 1" : ""} ORDER BY slug`,
    ).all() as any[];
    return rows.map(categoryFromRow);
  }

  async upsertProductRequirement(r: NewProductRequirement) {
    const existing = this.q(
      "SELECT * FROM product_requirements WHERE identity_key = ?",
    ).get(r.identityKey) as any;
    if (existing) {
      this.q(
        `UPDATE product_requirements SET description = ?, specifications = ?, quantity = ?,
          unit = ?, target_price = ?, currency = ?, target_delivery_date = ?, demand_class = ?,
          source_id = ?, award_lot_id = ?, updated_at = ?
        WHERE id = ?`,
      ).run(r.description, JSON.stringify(r.specifications), r.quantity, r.unit, r.targetPrice,
        r.currency, r.targetDeliveryDate, r.demandClass, r.sourceId, r.awardLotId, now(), existing.id);
      const row = this.q("SELECT * FROM product_requirements WHERE id = ?").get(existing.id);
      return { requirement: requirementFromRow(row), created: false };
    }
    const id = uuid();
    this.q(
      `INSERT INTO product_requirements (id, identity_key, buyer_company_id, award_lot_id,
        category_slug, description, specifications, quantity, unit, target_price, currency,
        target_delivery_date, demand_class, source_id)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    ).run(id, r.identityKey, r.buyerCompanyId, r.awardLotId, r.categorySlug, r.description,
      JSON.stringify(r.specifications), r.quantity, r.unit, r.targetPrice, r.currency,
      r.targetDeliveryDate, r.demandClass, r.sourceId);
    const row = this.q("SELECT * FROM product_requirements WHERE id = ?").get(id);
    return { requirement: requirementFromRow(row), created: true };
  }

  async listProductRequirements(opts?: { buyerCompanyId?: string; awardLotId?: string; demandClass?: DemandClass; limit?: number; offset?: number }) {
    const where: string[] = [];
    const params: (string | number)[] = [];
    if (opts?.buyerCompanyId) { where.push("buyer_company_id = ?"); params.push(opts.buyerCompanyId); }
    if (opts?.awardLotId) { where.push("award_lot_id = ?"); params.push(opts.awardLotId); }
    if (opts?.demandClass) { where.push("demand_class = ?"); params.push(opts.demandClass); }
    const whereSql = where.length ? `WHERE ${where.join(" AND ")}` : "";
    return (this.q(
      `SELECT * FROM product_requirements ${whereSql} ORDER BY created_at DESC LIMIT ? OFFSET ?`,
    ).all(...params, opts?.limit ?? 200, opts?.offset ?? 0) as any[]).map(requirementFromRow);
  }

  async setContactAuthority(brandId: string, contactId: string, a: {
    publishedTitle: string | null; authorityClass: BuyerAuthorityClass;
    authorityConfidence: ConfidenceLevel | null; authoritySourceId: string; authorityClassifiedAt: string;
  }) {
    // DB CHECKs enforce: classification needs source + timestamp; decision_maker needs title.
    this.q(
      `UPDATE contacts SET published_title = ?, authority_class = ?, authority_confidence = ?,
        authority_source_id = ?, authority_classified_at = ?, updated_at = ?
      WHERE id = ? AND brand_id = ?`,
    ).run(a.publishedTitle, a.authorityClass, a.authorityConfidence, a.authoritySourceId,
      a.authorityClassifiedAt, now(), contactId, brandId);
  }

  async verifyContactAuthority(brandId: string, contactId: string, verifiedAt: string) {
    this.q(
      "UPDATE contacts SET authority_verified_at = ?, updated_at = ? WHERE id = ? AND brand_id = ?",
    ).run(verifiedAt, now(), contactId, brandId);
  }

  async enqueueResearchTask(t: { kind: "award_buyer_research"; companyId: string | null; awardLotId: string; payload?: Record<string, unknown> }) {
    const existing = this.q(
      "SELECT * FROM research_tasks WHERE kind = ? AND award_lot_id = ?",
    ).get(t.kind, t.awardLotId) as any;
    if (existing) return { task: taskFromRow(existing), created: false };
    const id = uuid();
    this.q(
      "INSERT INTO research_tasks (id, kind, company_id, award_lot_id, payload) VALUES (?, ?, ?, ?, ?)",
    ).run(id, t.kind, t.companyId, t.awardLotId, JSON.stringify(t.payload ?? {}));
    return { task: taskFromRow(this.q("SELECT * FROM research_tasks WHERE id = ?").get(id)), created: true };
  }

  async listResearchTasks(opts?: { status?: ResearchTaskStatus; kind?: string; limit?: number }) {
    const where: string[] = [];
    const params: (string | number)[] = [];
    if (opts?.status) { where.push("status = ?"); params.push(opts.status); }
    if (opts?.kind) { where.push("kind = ?"); params.push(opts.kind); }
    const whereSql = where.length ? `WHERE ${where.join(" AND ")}` : "";
    return (this.q(
      `SELECT * FROM research_tasks ${whereSql} ORDER BY created_at DESC LIMIT ?`,
    ).all(...params, opts?.limit ?? 100) as any[]).map(taskFromRow);
  }

  async updateResearchTask(id: string, patch: Partial<Pick<ResearchTask, "status" | "attempts" | "lastError" | "payload" | "companyId">>) {
    const existing = this.q("SELECT * FROM research_tasks WHERE id = ?").get(id) as any;
    if (!existing) return;
    this.q(
      "UPDATE research_tasks SET status = ?, attempts = ?, last_error = ?, payload = ?, company_id = ?, updated_at = ? WHERE id = ?",
    ).run(patch.status ?? existing.status, patch.attempts ?? existing.attempts,
      patch.lastError !== undefined ? patch.lastError : existing.last_error,
      patch.payload ? JSON.stringify(patch.payload) : existing.payload,
      patch.companyId !== undefined ? patch.companyId : existing.company_id, now(), id);
  }

  // ── Stage 3b: commercial opportunity pipeline ──────────────────────────

  async createOpportunity(o: NewCommercialOpportunity) {
    const id = uuid();
    this.q(
      `INSERT INTO commercial_opportunities (id, brand_id, buyer_company_id,
        requirement_id, award_lot_id, registration_opportunity_id,
        primary_contact_id, origin, stage, demand_class, estimated_value,
        currency, value_basis, estimated_quantity, target_delivery_date,
        commercial_fit, confidence, score_explanation, next_action,
        owner_user_id, human_decision_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    ).run(id, o.brandId, o.buyerCompanyId, o.requirementId, o.awardLotId,
      o.registrationOpportunityId, o.primaryContactId, o.origin, o.stage,
      o.demandClass, o.estimatedValue, o.currency, o.valueBasis,
      o.estimatedQuantity, o.targetDeliveryDate, o.commercialFit ?? null,
      o.confidence ?? null, JSON.stringify(o.scoreExplanation ?? {}),
      o.nextAction, o.ownerUserId, o.humanDecisionAt ?? null);
    return opportunityFromRow(this.q("SELECT * FROM commercial_opportunities WHERE id = ?").get(id));
  }

  async findOpportunityByRequirement(brandId: string, requirementId: string) {
    const row = this.q(
      "SELECT * FROM commercial_opportunities WHERE brand_id = ? AND requirement_id = ?",
    ).get(brandId, requirementId) as any;
    return row ? opportunityFromRow(row) : null;
  }

  async getOpportunity(brandId: string, id: string) {
    const row = this.q(
      "SELECT * FROM commercial_opportunities WHERE brand_id = ? AND id = ?",
    ).get(brandId, id) as any;
    return row ? opportunityFromRow(row) : null;
  }

  async listOpportunities(brandId: string, opts?: { stage?: OpportunityStage; origin?: OpportunityOrigin; buyerCompanyId?: string; limit?: number; offset?: number }) {
    const where = ["brand_id = ?"];
    const params: (string | number)[] = [brandId];
    if (opts?.stage) { where.push("stage = ?"); params.push(opts.stage); }
    if (opts?.origin) { where.push("origin = ?"); params.push(opts.origin); }
    if (opts?.buyerCompanyId) { where.push("buyer_company_id = ?"); params.push(opts.buyerCompanyId); }
    const whereSql = `WHERE ${where.join(" AND ")}`;
    const total = (this.q(
      `SELECT COUNT(*) AS c FROM commercial_opportunities ${whereSql}`,
    ).get(...params) as any).c as number;
    const rows = this.q(
      `SELECT * FROM commercial_opportunities ${whereSql}
       ORDER BY created_at DESC LIMIT ? OFFSET ?`,
    ).all(...params, opts?.limit ?? 100, opts?.offset ?? 0) as any[];
    return { items: rows.map(opportunityFromRow), total };
  }

  async updateOpportunity(brandId: string, id: string, patch: OpportunityPatch) {
    const existing = this.q(
      "SELECT * FROM commercial_opportunities WHERE brand_id = ? AND id = ?",
    ).get(brandId, id) as any;
    if (!existing) return null;
    const value = <K extends keyof OpportunityPatch>(k: K, col: string) =>
      patch[k] !== undefined ? patch[k] : existing[col];
    this.q(
      `UPDATE commercial_opportunities SET stage = ?, demand_class = ?,
        estimated_value = ?, currency = ?, value_basis = ?,
        estimated_quantity = ?, target_delivery_date = ?, commercial_fit = ?,
        confidence = ?, score_explanation = ?, next_action = ?,
        owner_user_id = ?, primary_contact_id = ?, human_decision_at = ?,
        updated_at = ?
      WHERE brand_id = ? AND id = ?`,
    ).run(
      value("stage", "stage"), value("demandClass", "demand_class"),
      value("estimatedValue", "estimated_value"), value("currency", "currency"),
      value("valueBasis", "value_basis"), value("estimatedQuantity", "estimated_quantity"),
      value("targetDeliveryDate", "target_delivery_date"),
      value("commercialFit", "commercial_fit"), value("confidence", "confidence"),
      patch.scoreExplanation !== undefined ? JSON.stringify(patch.scoreExplanation) : existing.score_explanation,
      value("nextAction", "next_action"), value("ownerUserId", "owner_user_id"),
      value("primaryContactId", "primary_contact_id"),
      value("humanDecisionAt", "human_decision_at"),
      now(), brandId, id);
    return opportunityFromRow(this.q(
      "SELECT * FROM commercial_opportunities WHERE brand_id = ? AND id = ?",
    ).get(brandId, id));
  }

  async recordOpportunityEvent(e: { opportunityId: string; brandId: string; field: string; oldValue: string | null; newValue: string | null; actorId?: string | null }) {
    this.q(
      `INSERT INTO opportunity_events (id, opportunity_id, brand_id, field, old_value, new_value, actor_id)
       VALUES (?, ?, ?, ?, ?, ?, ?)`,
    ).run(uuid(), e.opportunityId, e.brandId, e.field, e.oldValue, e.newValue, e.actorId ?? null);
  }

  async listOpportunityEvents(brandId: string, opportunityId: string) {
    const rows = this.q(
      `SELECT * FROM opportunity_events WHERE brand_id = ? AND opportunity_id = ?
       ORDER BY created_at ASC`,
    ).all(brandId, opportunityId) as any[];
    return rows.map(eventFromRow);
  }

  async createRfq(r: NewRfq) {
    const id = uuid();
    this.q(
      `INSERT INTO rfqs (id, opportunity_id, brand_id, received_at, reference,
        specifications, quantities, target_price, currency, response_deadline,
        source_id, status)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    ).run(id, r.opportunityId, r.brandId, r.receivedAt ?? now(), r.reference,
      JSON.stringify(r.specifications ?? {}), JSON.stringify(r.quantities ?? {}),
      r.targetPrice, r.currency, r.responseDeadline, r.sourceId, r.status ?? "received");
    return rfqFromRow(this.q("SELECT * FROM rfqs WHERE id = ?").get(id));
  }

  async listRfqs(brandId: string, opportunityId: string) {
    const rows = this.q(
      "SELECT * FROM rfqs WHERE brand_id = ? AND opportunity_id = ? ORDER BY received_at DESC",
    ).all(brandId, opportunityId) as any[];
    return rows.map(rfqFromRow);
  }

  async updateRfqStatus(brandId: string, id: string, status: RfqStatus) {
    this.q("UPDATE rfqs SET status = ?, updated_at = ? WHERE brand_id = ? AND id = ?")
      .run(status, now(), brandId, id);
  }

  async createQuotation(qt: NewQuotation) {
    const id = uuid();
    this.q(
      `INSERT INTO quotations (id, opportunity_id, rfq_id, brand_id, items,
        total_amount, currency, status, submitted_at, notes)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    ).run(id, qt.opportunityId, qt.rfqId, qt.brandId, JSON.stringify(qt.items ?? {}),
      qt.totalAmount, qt.currency, qt.status ?? "draft", qt.submittedAt ?? null, qt.notes);
    return quotationFromRow(this.q("SELECT * FROM quotations WHERE id = ?").get(id));
  }

  async listQuotations(brandId: string, opportunityId: string) {
    const rows = this.q(
      "SELECT * FROM quotations WHERE brand_id = ? AND opportunity_id = ? ORDER BY created_at DESC",
    ).all(brandId, opportunityId) as any[];
    return rows.map(quotationFromRow);
  }

  async updateQuotation(brandId: string, id: string, patch: QuotationPatch) {
    const existing = this.q(
      "SELECT * FROM quotations WHERE brand_id = ? AND id = ?",
    ).get(brandId, id) as any;
    if (!existing) return null;
    this.q(
      `UPDATE quotations SET items = ?, total_amount = ?, currency = ?, rfq_id = ?,
        notes = ?, updated_at = ? WHERE brand_id = ? AND id = ?`,
    ).run(
      patch.items !== undefined ? JSON.stringify(patch.items) : existing.items,
      patch.totalAmount !== undefined ? patch.totalAmount : existing.total_amount,
      patch.currency !== undefined ? patch.currency : existing.currency,
      patch.rfqId !== undefined ? patch.rfqId : existing.rfq_id,
      patch.notes !== undefined ? patch.notes : existing.notes,
      now(), brandId, id,
    );
    return quotationFromRow(this.q(
      "SELECT * FROM quotations WHERE brand_id = ? AND id = ?",
    ).get(brandId, id));
  }

  async createOrder(o: NewOrder) {
    const id = uuid();
    this.q(
      `INSERT INTO orders (id, brand_id, opportunity_id, value, currency, notes, closed_at)
       VALUES (?, ?, ?, ?, ?, ?, ?)`,
    ).run(id, o.brandId, o.opportunityId, o.value, o.currency, o.notes, o.closedAt ?? now());
    return orderFromRow(this.q("SELECT * FROM orders WHERE id = ?").get(id));
  }

  async getOrderByOpportunity(brandId: string, opportunityId: string) {
    const row = this.q(
      "SELECT * FROM orders WHERE brand_id = ? AND opportunity_id = ?",
    ).get(brandId, opportunityId) as any;
    return row ? orderFromRow(row) : null;
  }

  async sumOrderValueByBrand(brandId: string) {
    const rows = this.q(
      "SELECT currency, SUM(value) AS total FROM orders WHERE brand_id = ? GROUP BY currency",
    ).all(brandId) as any[];
    return rows.map((r) => ({ currency: r.currency as string, total: r.total as number }));
  }

  async updateQuotationStatus(brandId: string, id: string, status: QuotationStatus, submittedAt?: string | null) {
    const existing = this.q("SELECT * FROM quotations WHERE brand_id = ? AND id = ?").get(brandId, id) as any;
    if (!existing) return;
    this.q("UPDATE quotations SET status = ?, submitted_at = ?, updated_at = ? WHERE brand_id = ? AND id = ?")
      .run(status, submittedAt !== undefined ? submittedAt : existing.submitted_at, now(), brandId, id);
  }

  // ── Stage 3d: manufacturer capabilities & supplier matching ────────────

  async upsertManufacturerCapability(c: NewManufacturerCapability) {
    const existing = this.q(
      `SELECT * FROM manufacturer_capabilities
       WHERE company_id = ? AND category_slug = ? AND source_id = ?`,
    ).get(c.companyId, c.categorySlug, c.sourceId) as any;
    if (existing) {
      // Merge: new evidence enriches the record, never wipes prior attributes.
      const merged = {
        ...parseJson<ManufacturerAttributes>(existing.attributes, {}),
        ...(c.attributes ?? {}),
      };
      this.q(
        "UPDATE manufacturer_capabilities SET attributes = ?, updated_at = ? WHERE id = ?",
      ).run(JSON.stringify(merged), now(), existing.id);
      return { capability: capabilityFromRow(this.q("SELECT * FROM manufacturer_capabilities WHERE id = ?").get(existing.id)), created: false };
    }
    const id = uuid();
    this.q(
      `INSERT INTO manufacturer_capabilities (id, company_id, category_slug, attributes, source_id)
       VALUES (?, ?, ?, ?, ?)`,
    ).run(id, c.companyId, c.categorySlug, JSON.stringify(c.attributes ?? {}), c.sourceId);
    return { capability: capabilityFromRow(this.q("SELECT * FROM manufacturer_capabilities WHERE id = ?").get(id)), created: true };
  }

  async listManufacturerCapabilities(opts?: { companyId?: string; categorySlug?: string; limit?: number }) {
    const where: string[] = [];
    const params: (string | number)[] = [];
    if (opts?.companyId) { where.push("company_id = ?"); params.push(opts.companyId); }
    if (opts?.categorySlug) { where.push("category_slug = ?"); params.push(opts.categorySlug); }
    const whereSql = where.length ? `WHERE ${where.join(" AND ")}` : "";
    const rows = this.q(
      `SELECT * FROM manufacturer_capabilities ${whereSql} ORDER BY created_at DESC LIMIT ?`,
    ).all(...params, opts?.limit ?? 500) as any[];
    return rows.map(capabilityFromRow);
  }

  async upsertSupplierMatch(m: NewSupplierMatch) {
    const existing = this.q(
      `SELECT * FROM supplier_matches
       WHERE requirement_id = ? AND manufacturer_company_id = ? AND brand_id = ?`,
    ).get(m.requirementId, m.manufacturerCompanyId, m.brandId) as any;
    if (existing) {
      // Re-score refreshes match data only — the human review status survives.
      this.q(
        `UPDATE supplier_matches SET match_score = ?, match_explanation = ?,
          price_position = ?, quality_notes = ?, compliance_notes = ?,
          delivery_notes = ?, updated_at = ?
        WHERE id = ?`,
      ).run(m.matchScore, JSON.stringify(m.matchExplanation ?? {}),
        m.pricePosition, m.qualityNotes, m.complianceNotes, m.deliveryNotes,
        now(), existing.id);
      return { match: matchFromRow(this.q("SELECT * FROM supplier_matches WHERE id = ?").get(existing.id)), created: false };
    }
    const id = uuid();
    this.q(
      `INSERT INTO supplier_matches (id, requirement_id, manufacturer_company_id,
        brand_id, match_score, match_explanation, price_position, quality_notes,
        compliance_notes, delivery_notes, status)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    ).run(id, m.requirementId, m.manufacturerCompanyId, m.brandId, m.matchScore,
      JSON.stringify(m.matchExplanation ?? {}), m.pricePosition, m.qualityNotes,
      m.complianceNotes, m.deliveryNotes, m.status ?? "new");
    return { match: matchFromRow(this.q("SELECT * FROM supplier_matches WHERE id = ?").get(id)), created: true };
  }

  async listSupplierMatches(brandId: string, opts?: { requirementId?: string; status?: SupplierMatchStatus; limit?: number; offset?: number }) {
    const where = ["brand_id = ?"];
    const params: (string | number)[] = [brandId];
    if (opts?.requirementId) { where.push("requirement_id = ?"); params.push(opts.requirementId); }
    if (opts?.status) { where.push("status = ?"); params.push(opts.status); }
    const whereSql = `WHERE ${where.join(" AND ")}`;
    const total = (this.q(`SELECT COUNT(*) AS c FROM supplier_matches ${whereSql}`).get(...params) as any).c as number;
    const rows = this.q(
      `SELECT * FROM supplier_matches ${whereSql}
       ORDER BY match_score DESC NULLS LAST, created_at DESC LIMIT ? OFFSET ?`,
    ).all(...params, opts?.limit ?? 200, opts?.offset ?? 0) as any[];
    return { items: rows.map(matchFromRow), total };
  }

  async setSupplierMatchStatus(brandId: string, matchId: string, status: SupplierMatchStatus) {
    this.q("UPDATE supplier_matches SET status = ?, updated_at = ? WHERE brand_id = ? AND id = ?")
      .run(status, now(), brandId, matchId);
  }

  // ── Email infrastructure (0013) — implementations in email-sqlite.ts ──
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

  close() {
    this.db.close();
  }
}

Object.assign(SqliteRepository.prototype, emailSqliteMethods);

function auditFromRow(r: any): AuditEvent {
  return {
    id: r.id, actorId: r.actor_id ?? null, actorEmail: r.actor_email ?? null,
    brandId: r.brand_id ?? null, entity: r.entity, entityId: r.entity_id ?? null,
    action: r.action, metadata: parseJson(r.metadata, {}), createdAt: r.created_at,
  };
}

function segmentFromRow(r: any): IcpSegment {
  return {
    id: r.id, brandId: r.brand_id, name: r.name, description: r.description ?? null,
    isActive: !!r.is_active,
    countries: parseJson<string[]>(r.countries, []), industries: parseJson<string[]>(r.industries, []),
    subIndustries: parseJson<string[]>(r.sub_industries, []), companyTypes: parseJson<string[]>(r.company_types, []),
    companySizes: parseJson<string[]>(r.company_sizes, []), buyerProfiles: parseJson<string[]>(r.buyer_profiles, []),
    productCategories: parseJson<string[]>(r.product_categories, []),
    exclusionCriteria: parseJson<string[]>(r.exclusion_criteria, []),
    scoringWeights: r.scoring_weights ? parseJson<ScoringWeights | null>(r.scoring_weights, null) : null,
    createdBy: r.created_by ?? null, createdAt: r.created_at, updatedAt: r.updated_at,
  };
}

function accountProfileFromRow(r: any): AccountProfile {
  return {
    brandId: r.brand_id, companyId: r.company_id,
    businessModel: r.business_model ?? null, purchasingRelevance: r.purchasing_relevance ?? null,
    documentedProjects: parseJson<DocumentedProject[]>(r.documented_projects, []),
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
    flags: parseJson<string[]>(r.flags, []),
    publishedTitle: r.published_title ?? null,
    authorityClass: r.authority_class ?? null,
    authorityConfidence: r.authority_confidence ?? null,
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
    durationMs: r.duration_ms ?? null, detail: parseJson<Record<string, unknown>>(r.detail, {}),
    createdAt: r.created_at,
  };
}

function qualificationFromRow(r: any): QualificationScore {
  return {
    id: r.id, brandId: r.brand_id, companyId: r.company_id, icpSegmentId: r.icp_segment_id ?? null,
    icpFit: r.icp_fit ?? null, productRelevance: r.product_relevance ?? null,
    buyingIntent: r.buying_intent ?? null, contactQuality: r.contact_quality ?? null,
    evidenceConfidence: r.evidence_confidence ?? null, commercialPotential: r.commercial_potential ?? null,
    composite: r.composite ?? null, explanations: parseJson<Record<string, unknown>>(r.explanations, {}),
    model: r.model, scoringVersion: r.scoring_version, computedAt: r.computed_at,
  };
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
    matchedCategories: parseJson<string[]>(r.matched_categories, []),
    matchedKeywords: parseJson<string[]>(r.matched_keywords, []),
    relevance: r.relevance ?? null, explanation: r.explanation ?? null,
    status: r.status, createdAt: r.created_at, updatedAt: r.updated_at,
  };
}


function boolInt(v: boolean | null): number | null {
  return v === null ? null : v ? 1 : 0;
}

function nullableBool(v: unknown): boolean | null {
  return v === null || v === undefined ? null : !!v;
}

function sroFromRow(r: any): SupplierRegistrationOpportunity {
  return {
    id: r.id, countryCode: r.country_code, region: r.region ?? null, jurisdiction: r.jurisdiction ?? null,
    institution: r.institution, portalName: r.portal_name ?? null,
    registrationUrl: r.registration_url ?? null, instructionsUrl: r.instructions_url ?? null,
    supplierCategory: r.supplier_category ?? "",
    commodityCodes: parseJson<string[]>(r.commodity_codes, []),
    eligibilityClass: r.eligibility_class,
    acceptedSupplierCountries: r.accepted_supplier_countries === null || r.accepted_supplier_countries === undefined
      ? null : parseJson<string[]>(r.accepted_supplier_countries, []),
    localIncorporationRequired: nullableBool(r.local_incorporation_required),
    localRepresentativeRequired: nullableBool(r.local_representative_required),
    localTaxRegistrationRequired: nullableBool(r.local_tax_registration_required),
    internationalBankAccepted: nullableBool(r.international_bank_accepted),
    localLanguageRequired: nullableBool(r.local_language_required),
    requiredCertifications: parseJson<string[]>(r.required_certifications, []),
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
    name: r.name, mandatory: !!r.mandatory, appliesTo: parseJson<string[]>(r.applies_to, []),
    notes: r.notes ?? null, createdAt: r.created_at,
  };
}

function srbrFromRow(r: any): SupplierRegistrationBrandRelevance {
  return {
    id: r.id, opportunityId: r.opportunity_id, brandId: r.brand_id,
    matchedCategories: parseJson<string[]>(r.matched_categories, []),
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
    missingRequirements: parseJson<string[]>(r.missing_requirements, []),
    blockingRequirements: parseJson<string[]>(r.blocking_requirements, []),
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
    sourceId: r.source_id, raw: parseJson<Record<string, unknown>>(r.raw, {}),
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
    brandRelevance: parseJson<Record<string, string[]>>(r.brand_relevance, {}),
    active: !!r.active, createdAt: r.created_at,
  };
}

function requirementFromRow(r: any): ProductRequirement {
  return {
    id: r.id, identityKey: r.identity_key, buyerCompanyId: r.buyer_company_id,
    awardLotId: r.award_lot_id ?? null, categorySlug: r.category_slug,
    description: r.description,
    specifications: parseJson<Record<string, unknown>>(r.specifications, {}),
    quantity: r.quantity ?? null, unit: r.unit ?? null,
    targetPrice: r.target_price ?? null, currency: r.currency ?? null,
    targetDeliveryDate: r.target_delivery_date ?? null,
    demandClass: r.demand_class, sourceId: r.source_id,
    createdAt: r.created_at, updatedAt: r.updated_at,
  };
}

function taskFromRow(r: any): ResearchTask {
  return {
    id: r.id, kind: r.kind, companyId: r.company_id ?? null, awardLotId: r.award_lot_id ?? null,
    status: r.status, payload: parseJson<Record<string, unknown>>(r.payload, {}),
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
    scoreExplanation: parseJson<Record<string, unknown>>(r.score_explanation, {}),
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
    specifications: parseJson<Record<string, unknown>>(r.specifications, {}),
    quantities: parseJson<Record<string, unknown>>(r.quantities, {}),
    targetPrice: r.target_price ?? null, currency: r.currency ?? null,
    responseDeadline: r.response_deadline ?? null, sourceId: r.source_id ?? null,
    status: r.status, createdAt: r.created_at, updatedAt: r.updated_at,
  };
}

function quotationFromRow(r: any): Quotation {
  return {
    id: r.id, opportunityId: r.opportunity_id, rfqId: r.rfq_id ?? null,
    brandId: r.brand_id,
    items: parseJson<Record<string, unknown>>(r.items, {}),
    totalAmount: r.total_amount ?? null, currency: r.currency ?? null,
    status: r.status, submittedAt: r.submitted_at ?? null, notes: r.notes ?? null,
    createdAt: r.created_at, updatedAt: r.updated_at,
  };
}

function orderFromRow(r: any): Order {
  return {
    id: r.id, brandId: r.brand_id, opportunityId: r.opportunity_id,
    value: r.value, currency: r.currency, notes: r.notes ?? null,
    closedAt: r.closed_at, createdAt: r.created_at,
  };
}

function capabilityFromRow(r: any): ManufacturerCapability {
  return {
    id: r.id, companyId: r.company_id, categorySlug: r.category_slug,
    attributes: parseJson<ManufacturerAttributes>(r.attributes, {}),
    sourceId: r.source_id, createdAt: r.created_at, updatedAt: r.updated_at,
  };
}

function matchFromRow(r: any): SupplierMatch {
  return {
    id: r.id, requirementId: r.requirement_id,
    manufacturerCompanyId: r.manufacturer_company_id, brandId: r.brand_id,
    matchScore: r.match_score ?? null,
    matchExplanation: parseJson<Record<string, unknown>>(r.match_explanation, {}),
    pricePosition: r.price_position ?? null,
    qualityNotes: r.quality_notes ?? null, complianceNotes: r.compliance_notes ?? null,
    deliveryNotes: r.delivery_notes ?? null, status: r.status,
    createdAt: r.created_at, updatedAt: r.updated_at,
  };
}
