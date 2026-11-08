/**
 * Shared domain types + the repository interface implemented by both the
 * Supabase driver (production stack) and the SQLite driver (local dev).
 * All methods that touch brand-scoped data take an explicit brandId that
 * the caller has already authorized via membership — and the Supabase
 * driver additionally enforces this with RLS at the database layer.
 */

export type BrandRole = "admin" | "researcher" | "sales";
export type CompanyStatus = "new" | "needs_review" | "approved" | "rejected";
export type JobStatus = "queued" | "running" | "succeeded" | "failed" | "cancelled";
export type JobOutcome = "found" | "duplicate" | "rejected" | "needs_review";

export interface Brand {
  id: string;
  slug: string;
  name: string;
  domain: string | null;
  active: boolean;
  targetConfig: TargetConfig;
  scoringConfig: ScoringConfig;
  createdAt: string;
}

export interface TargetConfig {
  positioning: string;
  geography: string;
  defaultCountries: string[];
  industries: string[];
  buyerTypes: string[];
  industryKeywords: string[];
  buyerKeywords: string[];
  signalKeywords: string[];
  /**
   * Off-target sector signals (fit-1.1.0). A match caps the fit score and
   * routes the company to review — banks/fashion/electronics etc. must not
   * reach a high fit score from generic keyword overlap alone.
   */
  negativeKeywords?: string[];
}

export interface ScoringWeights {
  industry: number;
  buyerRole: number;
  sourcing: number;
  signal: number;
  geography: number;
}

export interface ScoringConfig {
  weights: ScoringWeights;
}

export interface SessionUser {
  id: string;
  email: string;
  name: string | null;
}

export interface BrandWithRole extends Brand {
  role: BrandRole;
}

export interface Company {
  id: string;
  canonicalName: string;
  displayName: string;
  normalizedDomain: string | null;
  website: string | null;
  countryCode: string | null;
  industry: string | null;
  description: string | null;
  buyerType: string | null;
  buyingSignal: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface BrandCompany {
  brandId: string;
  companyId: string;
  status: CompanyStatus;
  fitScore: number | null;
  confidence: number | null;
  scoreExplanation: ScoreExplanation | null;
  flags: string[];
  notes: string | null;
  updatedAt: string;
}

export interface ScoreBreakdownItem {
  dimension: "industry" | "buyerRole" | "sourcing" | "signal" | "geography";
  weight: number;
  awarded: number;
  matched: string[];
  reason: string;
}

export interface ScoreExplanation {
  weights: ScoringWeights;
  breakdown: ScoreBreakdownItem[];
  total: number;
  confidence: number;
  computedAt: string;
  scoringVersion: string;
  /**
   * Buyer-relevance gate (fit-1.1.0): when set, the raw total was capped
   * because credible buyer relevance or on-target sector evidence was
   * missing. `total` is the capped value; `rawTotal` the uncapped one.
   */
  gate?: { applied: boolean; reason: string | null; rawTotal: number; cappedAt: number };
}

export interface CompanyListItem extends Company {
  brandStatus: CompanyStatus;
  fitScore: number | null;
  confidence: number | null;
  flags: string[];
}

export interface CompanyDetail extends Company {
  brand: BrandCompany;
  evidence: EvidenceWithSource[];
  history: AuditEvent[];
}

export interface Source {
  id: string;
  provider: string;
  sourceUrl: string | null;
  accessedAt: string;
  title: string | null;
  sourceType: string;
  usageRights: string | null;
  jobId: string | null;
}

export interface Evidence {
  id: string;
  companyId: string;
  sourceId: string | null;
  claimType: string;
  claimText: string;
  excerpt: string | null;
  observedAt: string;
  confidence: number | null;
}

export interface EvidenceWithSource extends Evidence {
  sourceUrl: string | null;
  sourceProvider: string | null;
}

export interface DiscoveryFilters {
  provider: "csv" | "google_cse" | "wikidata";
  geography: string; // "worldwide", ISO code, or comma-separated ISO codes
  niche: string;
  buyerType: string;
  csvContent?: string; // inline CSV for the csv provider
  csvFileName?: string;
  queries?: string[]; // extra query hints for search providers
}

export interface DiscoveryJob {
  id: string;
  brandId: string;
  brandName?: string;
  filters: DiscoveryFilters;
  status: JobStatus;
  requestedCount: number;
  foundCount: number;
  acceptedCount: number;
  duplicateCount: number;
  rejectedCount: number;
  needsReviewCount: number;
  error: string | null;
  attempts: number;
  maxAttempts: number;
  runAfter: string | null;
  lockedBy: string | null;
  lockedAt: string | null;
  createdBy: string | null;
  createdAt: string;
  startedAt: string | null;
  finishedAt: string | null;
}

export interface JobResult {
  id: string;
  jobId: string;
  companyId: string | null;
  outcome: JobOutcome;
  reason: string | null;
  identityKey: string;
  createdAt: string;
}

export interface AuditEvent {
  id: string;
  actorId: string | null;
  actorEmail?: string | null;
  brandId: string | null;
  entity: string;
  entityId: string | null;
  action: string;
  metadata: Record<string, unknown>;
  createdAt: string;
}

export interface CompanyListQuery {
  q?: string;
  status?: CompanyStatus;
  country?: string;
  industry?: string;
  sort?: "name" | "fit" | "confidence" | "updated" | "country";
  dir?: "asc" | "desc";
  limit?: number;
  offset?: number;
}

export interface DashboardStats {
  totalCompanies: number;
  byStatus: Record<CompanyStatus, number>;
  byCountry: { country: string; count: number }[];
  byProvider: { provider: string; count: number }[];
  jobs: { total: number; queued: number; running: number; succeeded: number; failed: number };
  duplicates: number;
  providerUsage: { provider: string; calls: number }[];
  recentJobs: DiscoveryJob[];
}

export interface NewCompany {
  canonicalName: string;
  displayName: string;
  normalizedDomain: string | null;
  website: string | null;
  countryCode: string | null;
  industry: string | null;
  description: string | null;
  buyerType: string | null;
  buyingSignal: string | null;
}

export interface Repository {
  readonly driver: "sqlite" | "supabase";

  // ── auth / tenancy ─────────────────────────────────────────
  getUserByEmail(email: string): Promise<{ id: string; email: string; name: string | null; passwordHash: string | null } | null>;
  createUser(email: string, name: string | null, passwordHash: string | null): Promise<string>;
  addMembership(userId: string, brandId: string, role: BrandRole): Promise<void>;
  getUserMembership(userId: string, brandId: string): Promise<BrandRole | null>;
  getUserBrands(userId: string): Promise<BrandWithRole[]>;

  // ── brands ─────────────────────────────────────────────────
  listBrands(): Promise<Brand[]>;
  getBrand(idOrSlug: string): Promise<Brand | null>;
  upsertBrand(brand: Omit<Brand, "id" | "createdAt"> & { id?: string }): Promise<string>;
  updateBrandConfigs(id: string, targetConfig: TargetConfig, scoringConfig: ScoringConfig): Promise<void>;

  // ── companies ──────────────────────────────────────────────
  findCompanyByDomain(domain: string): Promise<Company | null>;
  findCompanyByNameCountry(canonicalName: string, countryCode: string | null): Promise<Company | null>;
  insertCompany(c: NewCompany): Promise<Company>;
  updateCompany(brandId: string, companyId: string, patch: Partial<NewCompany>, actorId: string | null): Promise<void>;
  getBrandCompany(brandId: string, companyId: string): Promise<BrandCompany | null>;
  upsertBrandCompany(bc: Omit<BrandCompany, "updatedAt">): Promise<void>;
  listBrandCompanies(brandId: string, q: CompanyListQuery): Promise<{ items: CompanyListItem[]; total: number }>;
  getCompanyDetail(brandId: string, companyId: string): Promise<CompanyDetail | null>;
  setBrandCompanyStatus(brandId: string, companyIds: string[], status: CompanyStatus, actorId: string | null): Promise<number>;
  setBrandCompanyNotes(brandId: string, companyId: string, notes: string, actorId: string | null): Promise<void>;

  // ── sources & evidence ─────────────────────────────────────
  insertSource(s: Omit<Source, "id" | "accessedAt"> & { accessedAt?: string }): Promise<Source>;
  insertEvidence(e: Omit<Evidence, "id">): Promise<Evidence>;
  listBrandSources(brandId: string, limit?: number, offset?: number): Promise<{ items: (Source & { companyName: string | null })[]; total: number }>;

  // ── discovery jobs ─────────────────────────────────────────
  createJob(brandId: string, filters: DiscoveryFilters, requestedCount: number, createdBy: string | null, maxAttempts: number): Promise<DiscoveryJob>;
  getJob(id: string): Promise<DiscoveryJob | null>;
  listJobs(brandId: string, limit?: number): Promise<DiscoveryJob[]>;
  claimNextJob(workerId: string, leaseSeconds: number): Promise<DiscoveryJob | null>;
  releaseJobClaim(jobId: string, workerId: string): Promise<void>;
  rescheduleJob(jobId: string, runAfter: string, error: string | null): Promise<void>;
  completeJob(jobId: string, counts: { found: number; accepted: number; duplicate: number; rejected: number; needsReview: number }): Promise<void>;
  failJob(jobId: string, error: string): Promise<void>;
  insertJobResult(r: { jobId: string; companyId: string | null; outcome: JobOutcome; reason: string | null; identityKey: string }): Promise<boolean>;
  listJobResults(jobId: string, limit?: number): Promise<(JobResult & { companyName: string | null })[]>;

  // ── audit & stats ──────────────────────────────────────────
  insertAuditEvent(e: { actorId: string | null; brandId: string | null; entity: string; entityId: string | null; action: string; metadata?: Record<string, unknown> }): Promise<void>;
  getDashboardStats(brandId: string): Promise<DashboardStats>;
  recordProviderUsage(provider: string, calls: number): Promise<void>;

  close?(): void;
}
