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

// ── Phase C: commercial intelligence ─────────────────────────

export type ConfidenceLevel = "low" | "medium" | "high";
export type SignalStatus = "active" | "expired" | "dismissed";
export type EmailStatus = "unknown" | "found" | "verified" | "invalid";
export type ContactReviewStatus = "pending" | "approved" | "rejected";

export const SIGNAL_CATEGORIES = [
  "infrastructure_project", "factory_construction", "manufacturing_expansion",
  "government_tender", "private_procurement", "equipment_replacement",
  "retail_expansion", "product_launch", "distribution_agreement",
  "import_sourcing", "new_brand_development", "supplier_registration",
] as const;
export type SignalCategory = (typeof SIGNAL_CATEGORIES)[number];

export interface IcpSegment {
  id: string;
  brandId: string;
  name: string;
  description: string | null;
  isActive: boolean;
  countries: string[];
  industries: string[];
  subIndustries: string[];
  companyTypes: string[];
  companySizes: string[];
  buyerProfiles: string[];
  productCategories: string[];
  exclusionCriteria: string[];
  /** Null = inherit the brand-level scoringConfig weights. */
  scoringWeights: ScoringWeights | null;
  createdBy: string | null;
  createdAt: string;
  updatedAt: string;
}

export type NewIcpSegment = Omit<IcpSegment, "id" | "createdAt" | "updatedAt">;

export interface DocumentedProject {
  title: string;
  url?: string | null;
  date?: string | null;
  note?: string | null;
}

/**
 * Structured account research, 1:1 with a brand-company relationship.
 * Unknown fields stay null — never filled with guesses. Field-level
 * evidence linkage is enforced in application code, not by the database.
 */
export interface AccountProfile {
  brandId: string;
  companyId: string;
  businessModel: string | null;
  purchasingRelevance: string | null;
  documentedProjects: DocumentedProject[];
  expansionActivity: string | null;
  procurementActivity: string | null;
  sourcingInfo: string | null;
  competitorInfo: string | null;
  confidence: ConfidenceLevel | null;
  researchedAt: string | null;
  dataFreshnessAt: string | null;
  researchedBy: string | null;
  createdAt: string;
  updatedAt: string;
}

export type NewAccountProfile = Omit<AccountProfile, "createdAt" | "updatedAt">;

export interface Signal {
  id: string;
  brandId: string;
  companyId: string;
  icpSegmentId: string | null;
  category: SignalCategory;
  description: string;
  sourceId: string;
  publishedAt: string | null;
  detectedAt: string;
  confidence: ConfidenceLevel | null;
  commercialRelevance: string | null;
  recommendedAction: string | null;
  status: SignalStatus;
  expiresAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export type NewSignal = Omit<Signal, "id" | "status" | "detectedAt" | "createdAt" | "updatedAt"> & {
  detectedAt?: string;
};

export interface SignalListItem extends Signal {
  companyName: string | null;
  sourceUrl: string | null;
}

export interface Contact {
  id: string;
  brandId: string;
  companyId: string;
  fullName: string;
  role: string | null;
  department: string | null;
  profileUrl: string | null;
  email: string | null;
  emailStatus: EmailStatus;
  emailSourceId: string | null;
  verificationProvider: string | null;
  verifiedAt: string | null;
  influence: string | null;
  confidence: ConfidenceLevel | null;
  sourceId: string;
  reviewStatus: ContactReviewStatus;
  createdAt: string;
  updatedAt: string;
}

export type NewContact = Omit<Contact, "id" | "createdAt" | "updatedAt">;
export type ContactPatch = Partial<
  Pick<Contact, "fullName" | "role" | "department" | "profileUrl" | "email" | "emailStatus" |
    "emailSourceId" | "verificationProvider" | "verifiedAt" | "influence" | "confidence">
>;

export interface ContactListItem extends Contact {
  companyName: string | null;
}

export interface QualificationScore {
  id: string;
  brandId: string;
  companyId: string;
  icpSegmentId: string | null;
  icpFit: number | null;
  productRelevance: number | null;
  buyingIntent: number | null;
  contactQuality: number | null;
  evidenceConfidence: number | null;
  commercialPotential: number | null;
  composite: number | null;
  explanations: Record<string, unknown>;
  model: string;
  scoringVersion: string;
  computedAt: string;
}

export type NewQualificationScore = Omit<QualificationScore, "id" | "computedAt"> & {
  computedAt?: string;
};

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

  // ── ICP segments (Phase C) ─────────────────────────────────
  listIcpSegments(brandId: string, opts?: { includeInactive?: boolean }): Promise<IcpSegment[]>;
  getIcpSegment(brandId: string, segmentId: string): Promise<IcpSegment | null>;
  /** Throws on duplicate (brandId, name). */
  createIcpSegment(seg: NewIcpSegment): Promise<IcpSegment>;
  updateIcpSegment(brandId: string, segmentId: string, patch: Partial<Omit<NewIcpSegment, "brandId" | "createdBy">>): Promise<IcpSegment | null>;
  setIcpSegmentActive(brandId: string, segmentId: string, active: boolean): Promise<void>;

  // ── account profiles (Phase C) ─────────────────────────────
  getAccountProfile(brandId: string, companyId: string): Promise<AccountProfile | null>;
  upsertAccountProfile(p: NewAccountProfile): Promise<AccountProfile>;
  listAccountProfiles(brandId: string, opts?: { limit?: number; offset?: number }): Promise<{ items: (AccountProfile & { companyName: string | null })[]; total: number }>;

  // ── signals (Phase C) ──────────────────────────────────────
  /** Idempotent: same brand+company+source+category returns the existing row with created=false. */
  createSignal(s: NewSignal): Promise<{ signal: Signal; created: boolean }>;
  updateSignalStatus(brandId: string, signalId: string, status: SignalStatus): Promise<void>;
  listSignals(brandId: string, opts?: { status?: SignalStatus; companyId?: string; limit?: number; offset?: number }): Promise<{ items: SignalListItem[]; total: number }>;
  /** Marks active signals whose expires_at has passed as 'expired'. Returns the count. */
  expireStaleSignals(at?: string): Promise<number>;

  // ── contacts (Phase C) ─────────────────────────────────────
  /** Throws on duplicate normalized (brandId, companyId, fullName). */
  createContact(c: NewContact): Promise<Contact>;
  updateContact(brandId: string, contactId: string, patch: ContactPatch): Promise<Contact | null>;
  listContacts(brandId: string, opts?: { companyId?: string; reviewStatus?: ContactReviewStatus; limit?: number; offset?: number }): Promise<{ items: ContactListItem[]; total: number }>;
  setContactReviewStatus(brandId: string, contactIds: string[], status: ContactReviewStatus, actorId: string | null): Promise<number>;

  // ── qualification scores (Phase C) ─────────────────────────
  /** Append-only history. Composite must be computed by the caller from present dimensions only. */
  recordQualificationScore(q: NewQualificationScore): Promise<QualificationScore>;
  getLatestQualificationScore(brandId: string, companyId: string): Promise<QualificationScore | null>;
  listQualificationScores(brandId: string, companyId: string, limit?: number): Promise<QualificationScore[]>;

  close?(): void;
}
