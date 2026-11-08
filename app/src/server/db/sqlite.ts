import { createRequire } from "node:module";
import { mkdirSync } from "node:fs";
import path from "node:path";
import { randomUUID } from "node:crypto";
import { SQLITE_SCHEMA } from "./schema-sqlite";
import type {
  AuditEvent, Brand, BrandCompany, BrandRole, BrandWithRole, Company, CompanyDetail,
  CompanyListItem, CompanyListQuery, CompanyStatus, DashboardStats, DiscoveryFilters,
  DiscoveryJob, Evidence, EvidenceWithSource, JobOutcome, JobResult, NewCompany,
  Repository, ScoringConfig, Source, TargetConfig,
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

  async createUser(email: string, name: string | null, passwordHash: string | null) {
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
      `INSERT INTO brands (id, slug, name, domain, active, target_config, scoring_config)
       VALUES (?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT(slug) DO UPDATE SET name=excluded.name, domain=excluded.domain,
         active=excluded.active, target_config=excluded.target_config, scoring_config=excluded.scoring_config`,
    ).run(id, b.slug, b.name, b.domain, b.active ? 1 : 0, JSON.stringify(b.targetConfig), JSON.stringify(b.scoringConfig));
    const r = this.q("SELECT id FROM brands WHERE slug = ?").get(b.slug) as any;
    return r.id as string;
  }

  async updateBrandConfigs(id: string, targetConfig: TargetConfig, scoringConfig: ScoringConfig) {
    this.q("UPDATE brands SET target_config = ?, scoring_config = ? WHERE id = ?").run(
      JSON.stringify(targetConfig), JSON.stringify(scoringConfig), id,
    );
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

  close() {
    this.db.close();
  }
}

function auditFromRow(r: any): AuditEvent {
  return {
    id: r.id, actorId: r.actor_id ?? null, actorEmail: r.actor_email ?? null,
    brandId: r.brand_id ?? null, entity: r.entity, entityId: r.entity_id ?? null,
    action: r.action, metadata: parseJson(r.metadata, {}), createdAt: r.created_at,
  };
}
