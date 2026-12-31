/**
 * Shared domain types + the repository interface implemented by both the
 * Supabase driver (production stack) and the SQLite driver (local dev).
 * All methods that touch brand-scoped data take an explicit brandId that
 * the caller has already authorized via membership — and the Supabase
 * driver additionally enforces this with RLS at the database layer.
 */
import type {
  EmailAttachment, EmailCampaign, EmailCampaignRecipient, EmailDomain, EmailEvent, EmailEventType,
  EmailMailbox, EmailMessage, EmailSequenceStep, EmailSuppression, EmailThread,
  EmailThreadNote, NewEmailAttachment, RecipientStatus, SuppressionReason,
  Conversation, NewConversation,
} from "@/server/email/types";
import type { AiClassification } from "@/server/email/types";

export interface ThreadListItem extends EmailThread {
  contactName: string | null;
  contactEmail: string | null;
  companyName: string | null;
}
export interface LatestThreadMessage {
  threadId: string;
  fromAddress: string;
  preview: string;
  direction: "outbound" | "inbound";
  createdAt: string;
}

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
  /** Extended business identity (migration 0012). Optional; see business-profile.ts. */
  businessProfile?: import("@/server/business-profile").BusinessProfile;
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
  /** Optional per-brand override of the commercial scoring weights (§9). */
  commercial?: Partial<CommercialWeights>;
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
  provider: "csv" | "google_cse" | "tavily" | "wikidata";
  geography: string; // "worldwide", ISO code, or comma-separated ISO codes
  niche: string;
  buyerType: string;
  csvContent?: string; // inline CSV for the csv provider
  csvFileName?: string;
  queries?: string[]; // extra query hints for search providers
  /** When set, candidates are fit-scored against this ICP segment's own
   *  definition (industries/buyerProfiles/countries/scoringWeights)
   *  instead of the brand's default targetConfig - see fitScore.ts. */
  icpSegmentId?: string | null;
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
/**
 * Email integrity states (PERMA §5). `found` = discovered on a real source;
 * `generated` = pattern candidate (never auto-verified); `verified` = only a
 * real verification-provider response; `accept_all` = domain accepts any
 * mailbox, so ownership is unproven; `unknown` = no evidence either way.
 */
export type EmailStatus = "unknown" | "found" | "generated" | "verified" | "accept_all" | "invalid";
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

/**
 * A named catalog/product link a business maintains (e.g. different
 * catalogs for different retailer types). Resolved per recipient into the
 * {{catalog_url}} template variable by matching industryTag against the
 * recipient's own industry — see personalize() in server/email/guards.ts.
 * isDefault is the fallback when no tag matches (at most meaningful one
 * per brand; not enforced unique at the DB level, so "first default found"
 * wins if more than one is marked).
 */
export interface CatalogLink {
  id: string;
  brandId: string;
  label: string;
  url: string;
  industryTag: string | null;
  isDefault: boolean;
  createdAt: string;
}

export type NewCatalogLink = Omit<CatalogLink, "id" | "createdAt">;

/**
 * A category-level product record extracted from one of the brand's real
 * product catalogs (never a per-SKU parts database — the matching engine
 * reasons at the category level, same granularity the brief asks for).
 */
export interface Product {
  id: string;
  brandId: string;
  catalogName: string;
  category: string;
  description: string;
  industries: string[];
  sourceUrl: string | null;
  createdAt: string;
}

export type NewProduct = Omit<Product, "id" | "createdAt">;

export type ProductMatchClassification = "strong_fit" | "possible_fit" | "no_fit";

/**
 * A computed company↔product match. Rows are replace-all-for-company on
 * every recompute (never append-only) so re-scoring can never leave stale
 * duplicate matches behind as a company's evidence changes.
 */
export interface CompanyProductMatch {
  id: string;
  brandId: string;
  companyId: string;
  productId: string;
  classification: ProductMatchClassification;
  matchScore: number;
  reasoning: string;
  recommendedApproach: string | null;
  computedAt: string;
}

export type NewCompanyProductMatch = Omit<CompanyProductMatch, "id" | "computedAt">;

export interface CompanyProductMatchItem extends CompanyProductMatch {
  productCategory: string;
  productCatalogName: string;
  productSourceUrl: string | null;
}

export type DraftReviewStatus = "pending" | "approved" | "rejected" | "edited";

/**
 * A genuinely individual, AI-written email for one company — distinct from
 * an EmailCampaign's shared sequence-step template. Never implies send
 * permission: a send action must read an `approved` draft, never create
 * or send from one directly.
 */
export interface PersonalizedEmailDraft {
  id: string;
  brandId: string;
  companyId: string;
  contactId: string | null;
  campaignId: string | null;
  subject: string;
  body: string;
  /** Plain-language note of what the personalization was actually based on (matched product categories, distributor/end-user framing) — shown to the human reviewer for transparency. */
  basis: string;
  reviewStatus: DraftReviewStatus;
  reviewedBy: string | null;
  reviewedAt: string | null;
  generatedAt: string;
}

export type NewPersonalizedEmailDraft = Omit<PersonalizedEmailDraft, "id" | "reviewStatus" | "reviewedBy" | "reviewedAt" | "generatedAt">;

export interface PersonalizedEmailDraftItem extends PersonalizedEmailDraft {
  companyName: string;
  contactName: string | null;
  contactEmail: string | null;
}

export type QualityEntityType = "company" | "contact";
export type QualityDisposition = "accept" | "qualify" | "research" | "quarantine" | "reject";
export type QualityReviewStatus = "pending" | "accepted" | "rejected";

export interface QualityCheck {
  name: string;
  passed: boolean;
  detail: string;
}

export interface QualityCorrection {
  field: string;
  currentValue: string | null;
  proposedValue: string;
  reason: string;
}

/**
 * Autonomous Quality Control result (Phase 8) — human-in-the-loop variant.
 * A row here is a RECOMMENDATION only: `proposedCorrections` are never
 * written to the underlying company/contact record by the validator
 * itself. A human must call reviewQualityValidation to accept one, which
 * is what actually applies the field change (via the normal
 * updateCompany/updateContact path, preserving its own audit trail).
 */
export interface QualityValidation {
  id: string;
  brandId: string;
  entityType: QualityEntityType;
  entityId: string;
  validationVersion: string;
  checksPerformed: QualityCheck[];
  confidenceScore: number;
  detectedIssues: string[];
  proposedCorrections: QualityCorrection[];
  evidenceRefs: string[];
  recommendedDisposition: QualityDisposition;
  reviewStatus: QualityReviewStatus;
  reviewedBy: string | null;
  reviewedAt: string | null;
  validatedAt: string;
}

export type NewQualityValidation = Omit<QualityValidation, "id" | "reviewStatus" | "reviewedBy" | "reviewedAt" | "validatedAt">;

export interface QualityValidationItem extends QualityValidation {
  entityName: string;
}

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
  phone: string | null;
  /** Which provider surfaced this contact (provenance). */
  discoveredBy: string | null;
  /** Attribution/quality markers (migration 0004): 'group_domain_uncertain' | 'third_party_domain_reassigned' | … */
  flags: string[];
  /** Buyer-authority evidence (migration 0008). Classification requires
   *  authoritySourceId + authorityClassifiedAt (DB CHECK); decision_maker
   *  additionally requires publishedTitle (DB CHECK). */
  publishedTitle: string | null;
  authorityClass: BuyerAuthorityClass | null;
  authorityConfidence: ConfidenceLevel | null;
  authoritySourceId: string | null;
  authorityClassifiedAt: string | null;
  authorityVerifiedAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export type NewContact = Omit<Contact, "id" | "createdAt" | "updatedAt" | "phone" | "discoveredBy" | "flags" |
  "publishedTitle" | "authorityClass" | "authorityConfidence" | "authoritySourceId" |
  "authorityClassifiedAt" | "authorityVerifiedAt"> & {
  phone?: string | null;
  discoveredBy?: string | null;
  flags?: string[];
};
export type ContactPatch = Partial<
  Pick<Contact, "fullName" | "role" | "department" | "profileUrl" | "email" | "emailStatus" |
    "emailSourceId" | "verificationProvider" | "verifiedAt" | "influence" | "confidence" | "phone" | "flags">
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

// ── Phase D: provider engine (PERMA free-first architecture) ──

export type ProviderKind = "discovery" | "contact" | "verification" | "ai";
export type CostTier = "free" | "paid";
export type ProviderOperation = "search" | "contact_discovery" | "email_verification" | "ai_extract" | "ai_completion";
export type AttemptStatus = "success" | "failed" | "skipped";

export interface ProviderSettings {
  provider: string;
  label: string;
  kind: ProviderKind;
  costTier: CostTier;
  enabled: boolean;
  costPerCallCents: number;
  monthlyLimitCents: number | null;
  dailyCallLimit: number | null;
  /** Lower = preferred by the router. */
  priority: number;
  notes: string | null;
  updatedAt: string;
}

export type ProviderSettingsPatch = Partial<
  Pick<ProviderSettings, "enabled" | "costPerCallCents" | "monthlyLimitCents" | "dailyCallLimit" | "priority" | "notes">
>;

export interface BudgetSettings {
  /** PERMA default true: paid providers never run in free-only mode. */
  freeOnly: boolean;
  /** PERMA default 0: no paid spend without explicit admin approval. */
  monthlyBudgetCents: number;
  dailyCallLimit: number | null;
  updatedBy: string | null;
  updatedAt: string;
}

export interface ProviderAttempt {
  id: string;
  brandId: string | null;
  companyId: string | null;
  provider: string;
  operation: ProviderOperation;
  status: AttemptStatus;
  error: string | null;
  calls: number;
  costCents: number;
  results: number;
  durationMs: number | null;
  detail: Record<string, unknown>;
  createdAt: string;
}

export type NewProviderAttempt = Omit<ProviderAttempt, "id" | "createdAt">;

/** Measured provider performance (PERMA §7) — real numbers, no marketing. */
export interface ProviderPerformance {
  provider: string;
  attempts: number;
  successes: number;
  failures: number;
  results: number;
  costCents: number;
  contactsDiscovered: number;
  contactsApproved: number;
  emailsVerified: number;
  successRate: number | null; // null when no attempts
  approvalRate: number | null; // null when no contacts
  costPerApprovedContactCents: number | null;
}

/** Result of a real email verification call — the ONLY path to `verified`. */
export interface EmailVerificationResult {
  status: "verified" | "invalid" | "accept_all" | "unknown";
  provider: string;
  detail?: string | null;
}

/** A brand company eligible for contact enrichment. */
export interface EnrichmentCandidate {
  companyId: string;
  displayName: string;
  normalizedDomain: string | null;
  website: string | null;
}

export interface Repository {
  readonly driver: "sqlite" | "supabase";

  // ── auth / tenancy ─────────────────────────────────────────
  getUserByEmail(email: string): Promise<{ id: string; email: string; name: string | null; passwordHash: string | null } | null>;
  /** `password` is the PLAINTEXT initial password — each driver is responsible for
   *  storing it correctly (bcrypt hash for sqlite; a real Supabase Auth identity,
   *  via the service-role admin API, for supabase — a user created any other way
   *  for that driver could never actually sign in). */
  createUser(email: string, name: string | null, password: string): Promise<string>;
  addMembership(userId: string, brandId: string, role: BrandRole): Promise<void>;
  getUserMembership(userId: string, brandId: string): Promise<BrandRole | null>;
  getUserBrands(userId: string): Promise<BrandWithRole[]>;
  /** Everyone with a membership in this brand, for the Team & Access page. */
  listBrandMembers(brandId: string): Promise<{ userId: string; email: string; name: string | null; role: BrandRole }[]>;
  updateMembershipRole(userId: string, brandId: string, role: BrandRole): Promise<void>;
  /** Removes membership in this one brand only — never deletes the user's
   *  account or their access to any other brand they also belong to. */
  removeMembership(userId: string, brandId: string): Promise<void>;

  // ── brands ─────────────────────────────────────────────────
  listBrands(): Promise<Brand[]>;
  getBrand(idOrSlug: string): Promise<Brand | null>;
  upsertBrand(brand: Omit<Brand, "id" | "createdAt"> & { id?: string }): Promise<string>;
  updateBrandConfigs(id: string, targetConfig: TargetConfig, scoringConfig: ScoringConfig): Promise<void>;
  updateBusinessProfile(brandId: string, profile: import("@/server/business-profile").BusinessProfile): Promise<void>;

  // ── companies ──────────────────────────────────────────────
  findCompanyByDomain(domain: string): Promise<Company | null>;
  findCompanyByNameCountry(canonicalName: string, countryCode: string | null): Promise<Company | null>;
  /** Global registry size — used by ingestion integrity checks. */
  countCompanies(): Promise<number>;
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

  // ── catalog links (Phase 4) ────────────────────────────────
  listCatalogLinks(brandId: string): Promise<CatalogLink[]>;
  createCatalogLink(c: NewCatalogLink): Promise<string>;
  deleteCatalogLink(brandId: string, id: string): Promise<void>;

  // ── product catalog & matching (Phase 7) ───────────────────
  listProducts(brandId: string): Promise<Product[]>;
  createProduct(p: NewProduct): Promise<string>;
  /** Deletes any existing matches for (brandId, companyId) and inserts the new set in one transaction. */
  replaceCompanyProductMatches(brandId: string, companyId: string, matches: NewCompanyProductMatch[]): Promise<void>;
  listCompanyProductMatches(brandId: string, companyId: string): Promise<CompanyProductMatchItem[]>;

  // ── personalized email drafts (Phase 7) ────────────────────
  createPersonalizedEmailDraft(d: NewPersonalizedEmailDraft): Promise<string>;
  listPersonalizedEmailDrafts(brandId: string, opts?: { campaignId?: string; companyId?: string; reviewStatus?: DraftReviewStatus; limit?: number }): Promise<PersonalizedEmailDraftItem[]>;
  /** Setting status to "edited" should be paired with new subject/body; any other status leaves them untouched. */
  reviewPersonalizedEmailDraft(brandId: string, draftId: string, status: DraftReviewStatus, actorId: string | null, edited?: { subject: string; body: string }): Promise<void>;

  // ── autonomous quality control (Phase 8) ───────────────────
  createQualityValidation(v: NewQualityValidation): Promise<string>;
  listQualityValidations(brandId: string, opts?: { entityType?: QualityEntityType; entityId?: string; reviewStatus?: QualityReviewStatus; disposition?: QualityDisposition; limit?: number }): Promise<QualityValidationItem[]>;
  /** Marks the validation reviewed. Does NOT itself write proposedCorrections anywhere — the caller applies an accepted correction through the normal updateCompany/updateContact path first, then calls this to close out the recommendation. */
  reviewQualityValidation(brandId: string, validationId: string, status: "accepted" | "rejected", actorId: string | null): Promise<void>;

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

  // ── provider engine (Phase D, PERMA) ───────────────────────
  listProviderSettings(): Promise<ProviderSettings[]>;
  updateProviderSettings(provider: string, patch: ProviderSettingsPatch): Promise<ProviderSettings | null>;
  getBudgetSettings(): Promise<BudgetSettings>;
  updateBudgetSettings(patch: Partial<Pick<BudgetSettings, "freeOnly" | "monthlyBudgetCents" | "dailyCallLimit">>, actorId: string | null): Promise<BudgetSettings>;
  /** Append-only usage log. Every provider call is recorded. */
  recordProviderAttempt(a: NewProviderAttempt): Promise<void>;
  listProviderAttempts(brandId: string, opts?: { provider?: string; limit?: number; offset?: number }): Promise<{ items: ProviderAttempt[]; total: number }>;
  /** AI-expenditure visibility (roadmap P1 #6): sums `operation = 'ai_completion'`
   *  attempts for a brand since `sinceIso`, grouped by the feature name
   *  stored in `detail.feature`. */
  sumAiUsageByFeature(brandId: string, sinceIso: string): Promise<{ feature: string; calls: number; inputTokens: number; outputTokens: number }[]>;
  /** Measured per-provider performance for one brand (PERMA §7). */
  getProviderPerformance(brandId: string): Promise<ProviderPerformance[]>;
  /** Monthly paid spend in cents for the current calendar month (optionally one provider). */
  getMonthlySpendCents(provider?: string): Promise<number>;
  /** Calls made today, optionally scoped to one provider. */
  getDailyCalls(provider?: string): Promise<number>;
  /** Dedupe: find an existing contact by email within a brand. */
  findContactByEmail(brandId: string, email: string): Promise<Contact | null>;
  /** Companies with a website/domain that have no successful contact_discovery attempt within cooldownDays. */
  listEnrichmentCandidates(brandId: string, opts?: { limit?: number; cooldownDays?: number }): Promise<EnrichmentCandidate[]>;
  /** Recent attempt for one provider+company (cooldown / duplicate-enrichment check). */
  hasRecentAttempt(brandId: string, provider: string, companyId: string, operation: ProviderOperation, withinDays: number): Promise<boolean>;
  /**
   * The ONLY way an email becomes `verified`: a real verification result
   * from a configured verifier. `verifiedAt` is set only on status=verified.
   */
  applyEmailVerification(brandId: string, contactId: string, result: EmailVerificationResult): Promise<Contact | null>;

  // ── qualification scores (Phase C) ─────────────────────────
  /** Append-only history. Composite must be computed by the caller from present dimensions only. */
  recordQualificationScore(q: NewQualificationScore): Promise<QualificationScore>;
  getLatestQualificationScore(brandId: string, companyId: string): Promise<QualificationScore | null>;
  listQualificationScores(brandId: string, companyId: string, limit?: number): Promise<QualificationScore[]>;

  // ── tenders (Phase E) ──────────────────────────────────────
  /**
   * Insert or refresh a tender. Identity: (portal, portalTenderId), falling
   * back to (portal, trim(tenderRef), trim(procuringEntity)). Field changes
   * (status, closingAt, …) are recorded in tender_events.
   */
  upsertTender(t: NewTender): Promise<{ tender: Tender; created: boolean }>;
  insertTenderDocument(d: { tenderId: string; fileName: string | null; url: string }): Promise<void>;
  upsertTenderRelevance(r: NewTenderRelevance): Promise<TenderBrandRelevance>;
  setTenderRelevanceStatus(brandId: string, relevanceId: string, status: TenderRelevanceStatus): Promise<void>;
  listTenders(opts: TenderListQuery): Promise<{ items: TenderListItem[]; total: number }>;
  /** Dedupe helper: find a source row by its URL (signal/article dedupe). */
  findSourceByUrl(url: string): Promise<Source | null>;

  // ── supplier registration (Phase F) ────────────────────────
  /** Insert or refresh an opportunity. Identity: (countryCode, institution,
   *  supplierCategory). Watched-field changes log supplier_registration_events.
   *  Evidence fields (sourceId, lastCheckedAt) are never cleared by a null
   *  incoming value. */
  upsertRegistrationOpportunity(o: NewSupplierRegistrationOpportunity): Promise<{ opportunity: SupplierRegistrationOpportunity; created: boolean }>;
  upsertRegistrationRequirement(r: NewSupplierRegistrationRequirement): Promise<SupplierRegistrationRequirement>;
  /** Per-brand relevance; human review status preserved on reruns (FIX-1 pattern). */
  upsertRegistrationRelevance(r: NewSupplierRegistrationRelevance): Promise<SupplierRegistrationBrandRelevance>;
  setRegistrationRelevanceStatus(brandId: string, relevanceId: string, status: TenderRelevanceStatus): Promise<void>;
  /** Dedupe by (brand, category, name); verificationStatus preserved on update. */
  upsertSupplierDocument(d: NewSupplierDocument): Promise<{ document: SupplierDocument; created: boolean }>;
  listSupplierDocuments(brandId: string, opts?: { expiringWithinDays?: number }): Promise<SupplierDocument[]>;
  /** On existing rows refreshes eligibility data only; status + humanDecisionAt preserved. */
  upsertRegistrationApplication(a: NewSupplierRegistrationApplication): Promise<{ application: SupplierRegistrationApplication; created: boolean }>;
  /** Human workflow transition: sets humanDecisionAt + logs an event. */
  setApplicationStatus(brandId: string, applicationId: string, status: RegistrationApplicationStatus): Promise<void>;
  listRegistrationOpportunities(q: RegistrationListQuery): Promise<{ items: RegistrationListItem[]; total: number }>;
  getRegistrationRequirements(opportunityId: string): Promise<SupplierRegistrationRequirement[]>;
  upsertDocumentCoverage(c: Omit<DocumentCoverage, "createdAt" | "updatedAt">): Promise<DocumentCoverage>;
  listDocumentCoverage(applicationId: string): Promise<DocumentCoverage[]>;
  listRegistrationEvents(opts: { opportunityId?: string; applicationId?: string; brandId?: string; limit?: number }): Promise<SupplierRegistrationEvent[]>;

  // ── Stage 3a: award & buyer intelligence ──────────────────────────────
  /** Identity: (portal, identityKey). Repeat ingestion refreshes lastSeenAt
   *  and mutable fields; never duplicates. */
  upsertContractAward(a: NewContractAward): Promise<{ award: ContractAward; created: boolean }>;
  listContractAwards(opts?: { tenderId?: string; limit?: number; offset?: number }): Promise<ContractAward[]>;
  /** Identity: (awardId, lotKey). Distinct lots never collapse. */
  upsertAwardLot(l: NewAwardLot): Promise<{ lot: AwardLot; created: boolean }>;
  listAwardLots(opts?: { awardId?: string; unresolvedOnly?: boolean; winnerCompanyId?: string; limit?: number }): Promise<AwardLot[]>;
  /** Auditable winner resolution; null re-opens (unresolves). */
  resolveAwardWinner(lotId: string, companyId: string | null): Promise<void>;
  upsertCompanyRole(r: { companyId: string; role: CompanyRole; sourceId: string }): Promise<CompanyRoleRecord>;
  listCompanyRoles(companyId: string): Promise<CompanyRoleRecord[]>;
  listProductCategories(activeOnly?: boolean): Promise<ProductCategory[]>;
  /** Identity: identityKey. Rerun-safe. */
  upsertProductRequirement(r: NewProductRequirement): Promise<{ requirement: ProductRequirement; created: boolean }>;
  listProductRequirements(opts?: { buyerCompanyId?: string; awardLotId?: string; demandClass?: DemandClass; limit?: number; offset?: number }): Promise<ProductRequirement[]>;
  /** Evidence-backed authority classification (DB CHECKs enforce evidence). */
  setContactAuthority(brandId: string, contactId: string, a: {
    publishedTitle: string | null;
    authorityClass: BuyerAuthorityClass;
    authorityConfidence: ConfidenceLevel | null;
    authoritySourceId: string;
    authorityClassifiedAt: string;
  }): Promise<void>;
  /** Human verification of an existing classification. */
  verifyContactAuthority(brandId: string, contactId: string, verifiedAt: string): Promise<void>;
  /** One research task per (kind, awardLotId) — dedupe built in. */
  enqueueResearchTask(t: { kind: "award_buyer_research"; companyId: string | null; awardLotId: string; payload?: Record<string, unknown> }): Promise<{ task: ResearchTask; created: boolean }>;
  listResearchTasks(opts?: { status?: ResearchTaskStatus; kind?: string; limit?: number }): Promise<ResearchTask[]>;
  updateResearchTask(id: string, patch: Partial<Pick<ResearchTask, "status" | "attempts" | "lastError" | "payload" | "companyId">>): Promise<void>;

  // ── Stage 3b: commercial opportunity pipeline ─────────────────────────
  /** One opportunity per brand per requirement (service enforces via
   *  findOpportunityByRequirement + insert; DB unique backs it up). */
  createOpportunity(o: NewCommercialOpportunity): Promise<CommercialOpportunity>;
  findOpportunityByRequirement(brandId: string, requirementId: string): Promise<CommercialOpportunity | null>;
  getOpportunity(brandId: string, id: string): Promise<CommercialOpportunity | null>;
  listOpportunities(brandId: string, opts?: { stage?: OpportunityStage; origin?: OpportunityOrigin; buyerCompanyId?: string; limit?: number; offset?: number }): Promise<{ items: CommercialOpportunity[]; total: number }>;
  /** Service-controlled patch; stage changes go through the pipeline service
   *  which also logs an event + humanDecisionAt. */
  updateOpportunity(brandId: string, id: string, patch: OpportunityPatch): Promise<CommercialOpportunity | null>;
  recordOpportunityEvent(e: { opportunityId: string; brandId: string; field: string; oldValue: string | null; newValue: string | null; actorId?: string | null }): Promise<void>;
  listOpportunityEvents(brandId: string, opportunityId: string): Promise<OpportunityEvent[]>;
  createRfq(r: NewRfq): Promise<Rfq>;
  listRfqs(brandId: string, opportunityId: string): Promise<Rfq[]>;
  updateRfqStatus(brandId: string, id: string, status: RfqStatus): Promise<void>;
  createQuotation(q: NewQuotation): Promise<Quotation>;
  listQuotations(brandId: string, opportunityId: string): Promise<Quotation[]>;
  updateQuotation(brandId: string, id: string, patch: QuotationPatch): Promise<Quotation | null>;
  updateQuotationStatus(brandId: string, id: string, status: QuotationStatus, submittedAt?: string | null): Promise<void>;
  createOrder(o: NewOrder): Promise<Order>;
  getOrderByOpportunity(brandId: string, opportunityId: string): Promise<Order | null>;
  sumOrderValueByBrand(brandId: string): Promise<{ currency: string; total: number }[]>;

  // ── Stage 3d: manufacturer capabilities & supplier matching ───────────
  /** Identity: (companyId, categorySlug, sourceId). Evidence-bound. */
  upsertManufacturerCapability(c: NewManufacturerCapability): Promise<{ capability: ManufacturerCapability; created: boolean }>;
  listManufacturerCapabilities(opts?: { companyId?: string; categorySlug?: string; limit?: number }): Promise<ManufacturerCapability[]>;
  /** Identity: (requirementId, manufacturerCompanyId, brandId). Re-scoring
   *  refreshes match data but NEVER overwrites the human review status. */
  upsertSupplierMatch(m: NewSupplierMatch): Promise<{ match: SupplierMatch; created: boolean }>;
  listSupplierMatches(brandId: string, opts?: { requirementId?: string; status?: SupplierMatchStatus; limit?: number; offset?: number }): Promise<{ items: SupplierMatch[]; total: number }>;
  setSupplierMatchStatus(brandId: string, matchId: string, status: SupplierMatchStatus): Promise<void>;

  // ── Email infrastructure (migration 0013) ───────────────────
  listMailboxes(brandId: string): Promise<EmailMailbox[]>;
  getMailbox(id: string): Promise<EmailMailbox | null>;
  createMailbox(m: Omit<EmailMailbox, "id" | "createdAt" | "lastSyncAt" | "bounceCount" | "complaintCount" | "syncBacklog"> & { id?: string }): Promise<string>;
  updateMailbox(id: string, patch: Partial<Pick<EmailMailbox, "name" | "providerConfig" | "sendingStatus" | "authStatus" | "health" | "dailyLimit" | "hourlyLimit" | "timezone" | "lastSyncAt" | "syncBacklog">>): Promise<void>;
  deleteMailbox(id: string): Promise<void>;
  setMailboxSecrets(id: string, enc: string): Promise<void>;
  getMailboxSecrets(id: string): Promise<string | null>;

  listDomains(brandId: string): Promise<EmailDomain[]>;
  upsertDomain(brandId: string, domain: string): Promise<string>;
  updateDomain(id: string, patch: Partial<Pick<EmailDomain, "verified" | "spfStatus" | "dkimStatus" | "dmarcStatus" | "checkedAt">>): Promise<void>;

  createCampaign(c: Omit<EmailCampaign, "id" | "createdAt" | "autoPausedAt" | "autoPauseReason"> & { id?: string }): Promise<string>;
  getCampaign(id: string): Promise<EmailCampaign | null>;
  listCampaigns(brandId: string): Promise<EmailCampaign[]>;
  updateCampaign(id: string, patch: Partial<Omit<EmailCampaign, "id" | "brandId" | "createdAt">>): Promise<void>;
  /**
   * Real send volume and real bounce/complaint damage for one campaign,
   * for the auto-pause safety check. `sent` comes from "sent" email_events
   * (written on every successful send, regardless of ESP). `bouncedOrComplained`
   * counts this campaign's recipients whose contact email appears in
   * email_suppressions with reason hard_bounce/complaint - the one table
   * both the DSN-bounce path and every provider webhook path reliably
   * write to, unlike email_events' bounced/complaint types which aren't
   * written by the webhook path at all.
   */
  getCampaignHealthStats(campaignId: string): Promise<{ sent: number; bouncedOrComplained: number }>;

  setSequenceSteps(campaignId: string, steps: Omit<EmailSequenceStep, "id" | "campaignId">[]): Promise<void>;
  listSequenceSteps(campaignId: string): Promise<EmailSequenceStep[]>;

  addCampaignRecipients(campaignId: string, contactIds: string[]): Promise<{ added: number; duplicates: number; suppressed: number }>;
  listCampaignRecipients(campaignId: string, opts?: { status?: RecipientStatus; limit?: number; offset?: number }): Promise<{ items: EmailCampaignRecipient[]; total: number }>;
  listDueRecipients(nowIso: string, limit: number): Promise<EmailCampaignRecipient[]>;
  getRecipient(id: string): Promise<EmailCampaignRecipient | null>;
  getRecipientByToken(token: string): Promise<EmailCampaignRecipient | null>;
  updateRecipient(id: string, patch: Partial<Pick<EmailCampaignRecipient, "status" | "currentStep" | "nextSendAt" | "sentCount" | "lastEventAt">>): Promise<void>;

  isSuppressed(brandId: string, email: string): Promise<boolean>;
  addSuppression(s: { brandId: string; emailAddress: string; domain?: string | null; reason: SuppressionReason; source: string }): Promise<boolean>;
  listSuppressions(brandId: string, opts?: { q?: string; limit?: number; offset?: number }): Promise<{ items: EmailSuppression[]; total: number }>;
  removeSuppression(id: string, brandId: string): Promise<void>;

  /** Roadmap P1 #7: creates the channel-neutral conversation row that
   *  createThread links every new email thread to. */
  createConversation(c: NewConversation): Promise<string>;
  getConversation(id: string): Promise<Conversation | null>;
  createThread(t: Omit<EmailThread, "id" | "createdAt" | "conversationId"> & { id?: string; conversationId?: string | null }): Promise<string>;
  getThread(id: string): Promise<EmailThread | null>;
  updateThread(id: string, patch: Partial<Pick<EmailThread, "subject" | "status" | "assignedTo" | "starred" | "needsAttention" | "isRead" | "contactId" | "companyId" | "campaignId" | "recipientId" | "mailboxId" | "lastMessageAt">>): Promise<void>;
  listThreads(brandId: string, opts?: { status?: "open" | "archived"; starred?: boolean; campaignId?: string; q?: string; limit?: number; offset?: number }): Promise<{ items: ThreadListItem[]; total: number }>;
  /** Open, unread threads - for the sidebar's Inbox badge. */
  countUnreadThreads(brandId: string): Promise<number>;
  getLatestMessages(threadIds: string[]): Promise<LatestThreadMessage[]>;

  createMessage(m: Omit<EmailMessage, "id" | "createdAt">): Promise<{ id: string; duplicate: boolean }>;
  listMessages(threadId: string): Promise<EmailMessage[]>;
  getMessage(id: string): Promise<EmailMessage | null>;
  getMessageByRfc(mailboxId: string, rfcMessageId: string): Promise<EmailMessage | null>;
  setMessageAi(id: string, ai: { aiClassification: AiClassification; aiConfidence: number; aiSummary: string; aiRecommendedAction: string; classifiedAt: string }): Promise<void>;
  /** Used only by the MIME repair utility (server/email/repair.ts). Does not
   * touch any other column — threading, sender, timestamps are untouched. */
  updateMessageBodyText(id: string, bodyText: string): Promise<void>;

  addThreadNote(n: Omit<EmailThreadNote, "id" | "createdAt">): Promise<string>;
  listThreadNotes(threadId: string): Promise<EmailThreadNote[]>;

  // ── attachments (Phase 4) ──────────────────────────────────
  createAttachment(a: NewEmailAttachment): Promise<string>;
  listAttachments(messageId: string): Promise<EmailAttachment[]>;
  /** Fetches the real file bytes - a separate call from listAttachments so
   *  listing a conversation never pulls attachment content into memory. */
  getAttachmentData(id: string): Promise<{ data: Buffer; filename: string; contentType: string; messageId: string } | null>;

  addEvent(e: Omit<EmailEvent, "id" | "createdAt">): Promise<string>;
  countEvents(brandId: string, type: EmailEventType, sinceIso?: string): Promise<number>;
  countMailboxEvents(mailboxId: string, type: EmailEventType, sinceIso: string): Promise<number>;
  getEmailStats(brandId: string): Promise<{ sent: number; delivered: number; opened: number; bounced: number; complaints: number; replies: number; activeCampaigns: number; totalCampaigns: number }>;

  logWebhookEvent(provider: string, providerEventId: string, payload: Record<string, unknown>, brandId: string | null): Promise<"inserted" | "duplicate">;
  markWebhookProcessed(id: string): Promise<void>;

  getSyncCursor(mailboxId: string): Promise<string | null>;
  setSyncCursor(mailboxId: string, cursor: string): Promise<void>;

  getContactEmail(contactId: string): Promise<string | null>;
  getContactBrief(contactId: string): Promise<{ email: string | null; fullName: string | null; title: string | null; companyId: string | null; companyName: string | null; industry: string | null; country: string | null; website: string | null; emailStatus: EmailStatus } | null>;

  close?(): void;
}

// ── Phase E: procurement intelligence ────────────────────────

export interface Tender {
  id: string;
  portal: string;
  portalTenderId: string;
  tenderRef: string | null;
  ocid: string | null;
  title: string;
  description: string | null;
  procuringEntity: string;
  companyId: string | null;
  countryCode: string | null;
  province: string | null;
  category: string | null;
  procurementType: string | null;
  status: string;
  publishedAt: string | null;
  closingAt: string | null;
  estimatedValue: number | null;
  currency: string | null;
  tenderUrl: string | null;
  contactName: string | null;
  contactEmail: string | null;
  contactPhone: string | null;
  firstSeenAt: string;
  lastSeenAt: string;
  createdAt: string;
  updatedAt: string;
}

export type NewTender = Omit<Tender, "id" | "firstSeenAt" | "lastSeenAt" | "createdAt" | "updatedAt">;

export interface TenderDocument {
  id: string;
  tenderId: string;
  fileName: string | null;
  url: string;
  createdAt: string;
}

export type TenderRelevanceStatus = "new" | "reviewed" | "dismissed" | "accepted";

export interface TenderBrandRelevance {
  id: string;
  tenderId: string;
  brandId: string;
  matchedCategories: string[];
  matchedKeywords: string[];
  relevance: ConfidenceLevel | null;
  explanation: string | null;
  status: TenderRelevanceStatus;
  createdAt: string;
  updatedAt: string;
}

export type NewTenderRelevance = Omit<TenderBrandRelevance, "id" | "createdAt" | "updatedAt">;

export interface TenderListItem extends Tender {
  documents: TenderDocument[];
  relevance: TenderBrandRelevance | null;
  companyName: string | null;
}

export interface TenderListQuery {
  brandId?: string;
  status?: string;
  relevanceStatus?: TenderRelevanceStatus;
  minRelevance?: ConfidenceLevel;
  countryCode?: string;
  category?: string;
  publishedAfter?: string;
  closingBefore?: string;
  closingAfter?: string;
  limit?: number;
  offset?: number;
}

// ── Phase F: supplier registration intelligence (worldwide) ──

export type RegistrationRegion =
  | "africa" | "asia" | "europe" | "north_america" | "south_america"
  | "middle_east" | "oceania" | "multilateral";
export type RegistrationJurisdiction =
  | "national" | "state_province" | "municipal" | "soe" | "institutional"
  | "multilateral" | "corporate";
export type RegistrationEligibilityClass =
  | "international_accepted" | "international_conditional"
  | "local_incorporation_mandatory" | "local_representative_mandatory" | "unknown";
export type RegistrationModel =
  | "open" | "periodic" | "tender_specific" | "invitation_only" | "closed" | "unavailable";
export type RegistrationVerification = "verified" | "needs_verification" | "unverifiable";
export type RegistrationApplicationStatus =
  | "researching" | "preparing" | "ready" | "submitted_manually" | "approved" | "rejected" | "expired";
export type RegistrationEligibilityStatus =
  | "eligible" | "potentially_eligible" | "ineligible" | "unknown";
export type SupplierDocumentStatus = "uploaded" | "verified" | "expired" | "rejected";
export type DocumentCoverageState = "missing" | "covered" | "expired" | "needs_renewal";
export type RegistrationRequirementType = "document" | "eligibility" | "certification" | "financial" | "legal";

export interface SupplierRegistrationOpportunity {
  id: string;
  countryCode: string; // ISO-3166 alpha-2; 'XX' = multilateral
  region: RegistrationRegion | null;
  jurisdiction: RegistrationJurisdiction | null;
  institution: string;
  portalName: string | null;
  registrationUrl: string | null;
  instructionsUrl: string | null;
  supplierCategory: string; // '' = general
  commodityCodes: string[];
  eligibilityClass: RegistrationEligibilityClass;
  acceptedSupplierCountries: string[] | null;
  localIncorporationRequired: boolean | null;
  localRepresentativeRequired: boolean | null;
  localTaxRegistrationRequired: boolean | null;
  internationalBankAccepted: boolean | null;
  localLanguageRequired: boolean | null;
  requiredCertifications: string[];
  registrationFeeAmount: number | null;
  registrationFeeCurrency: string | null;
  registrationDuration: string | null;
  renewalNotes: string | null;
  registrationModel: RegistrationModel;
  opensAt: string | null;
  closesAt: string | null;
  sourceId: string | null;
  verificationStatus: RegistrationVerification;
  lastCheckedAt: string | null;
  createdAt: string;
  updatedAt: string;
}
export type NewSupplierRegistrationOpportunity =
  Omit<SupplierRegistrationOpportunity, "id" | "createdAt" | "updatedAt">;

export interface SupplierRegistrationRequirement {
  id: string;
  opportunityId: string;
  requirementType: RegistrationRequirementType;
  name: string;
  mandatory: boolean;
  appliesTo: string[];
  notes: string | null;
  createdAt: string;
}
export type NewSupplierRegistrationRequirement =
  Omit<SupplierRegistrationRequirement, "id" | "createdAt">;

export interface SupplierRegistrationBrandRelevance {
  id: string;
  opportunityId: string;
  brandId: string;
  matchedCategories: string[];
  relevance: ConfidenceLevel | null; // null = not relevant to this brand
  explanation: string | null;
  status: TenderRelevanceStatus; // human decision — preserved on reruns
  createdAt: string;
  updatedAt: string;
}
export type NewSupplierRegistrationRelevance =
  Omit<SupplierRegistrationBrandRelevance, "id" | "createdAt" | "updatedAt">;

export interface SupplierDocument {
  id: string;
  brandId: string;
  category: string; // company | financial | compliance | product
  name: string;
  storagePath: string; // brand-prefixed private key, never a public URL
  issuedAt: string | null;
  expiresAt: string | null;
  verificationStatus: SupplierDocumentStatus;
  uploadedBy: string | null;
  createdAt: string;
  updatedAt: string;
}
export type NewSupplierDocument = Omit<SupplierDocument, "id" | "createdAt" | "updatedAt">;

export interface SupplierRegistrationApplication {
  id: string;
  brandId: string;
  opportunityId: string;
  status: RegistrationApplicationStatus; // human workflow — preserved on reruns
  eligibilityStatus: RegistrationEligibilityStatus | null;
  missingRequirements: string[];
  blockingRequirements: string[];
  nextAction: string | null;
  humanDecisionAt: string | null;
  createdAt: string;
  updatedAt: string;
}
export type NewSupplierRegistrationApplication =
  Omit<SupplierRegistrationApplication, "id" | "createdAt" | "updatedAt">;

export interface DocumentCoverage {
  applicationId: string;
  requirementId: string;
  documentId: string | null;
  brandId: string;
  coverage: DocumentCoverageState;
  createdAt: string;
  updatedAt: string;
}

export interface SupplierRegistrationEvent {
  id: string;
  opportunityId: string | null;
  applicationId: string | null;
  brandId: string | null; // null = opportunity-level (shared)
  field: string;
  oldValue: string | null;
  newValue: string | null;
  createdAt: string;
}

export interface RegistrationListQuery {
  brandId?: string;
  region?: RegistrationRegion;
  countryCode?: string;
  eligibilityClass?: RegistrationEligibilityClass;
  registrationModel?: RegistrationModel;
  relevanceStatus?: TenderRelevanceStatus;
  minRelevance?: ConfidenceLevel;
  closingBefore?: string;
  limit?: number;
  offset?: number;
}

export interface RegistrationListItem extends SupplierRegistrationOpportunity {
  relevance: SupplierRegistrationBrandRelevance | null;
}

// ── Stage 3a: award & buyer intelligence (migration 0008) ──

export type CompanyRole =
  | "prime_contractor" | "tender_winner" | "project_developer" | "distributor"
  | "importer" | "wholesaler" | "corporate_procurement"
  | "institutional_purchasing" | "manufacturer";
export type DemandClass = "confirmed" | "publicly_announced" | "inferred" | "potential";
export type BuyerAuthorityClass = "decision_maker" | "influencer" | "gatekeeper" | "generic";
export type ResearchTaskStatus = "pending" | "running" | "done" | "failed";

export interface ContractAward {
  id: string;
  portal: string;
  /** App-computed identity: tier1 portal_award_id / tier2 notice_ref+institution / tier3 fallback hash. */
  identityKey: string;
  portalAwardId: string | null;
  noticeRef: string | null;
  tenderId: string | null;
  title: string;
  institution: string;
  countryCode: string | null;
  /** Published contract value — the buyer's contract, NEVER our revenue. */
  totalValue: number | null;
  currency: string | null;
  publishedAt: string | null;
  sourceId: string;
  raw: Record<string, unknown>;
  firstSeenAt: string;
  lastSeenAt: string;
  createdAt: string;
  updatedAt: string;
}
export type NewContractAward = Omit<ContractAward, "id" | "firstSeenAt" | "lastSeenAt" | "createdAt" | "updatedAt">;

export interface AwardLot {
  id: string;
  awardId: string;
  /** App-computed: lotNumber|lower(trim(winnerNameRaw)) — distinct lots never collapse. */
  lotKey: string;
  lotNumber: string | null;
  title: string | null;
  scope: string | null;
  /** null = winner UNRESOLVED (never guessed). */
  winnerCompanyId: string | null;
  winnerNameRaw: string | null;
  winnerResolvedAt: string | null;
  lotValue: number | null;
  currency: string | null;
  contractDuration: string | null;
  awardedAt: string | null;
  sourceId: string | null;
  createdAt: string;
  updatedAt: string;
}
export type NewAwardLot = Omit<AwardLot, "id" | "winnerResolvedAt" | "createdAt" | "updatedAt">;

export interface CompanyRoleRecord {
  id: string;
  companyId: string;
  role: CompanyRole;
  sourceId: string;
  createdAt: string;
}

export interface ProductCategory {
  slug: string;
  label: string;
  brandRelevance: Record<string, string[]>;
  active: boolean;
  createdAt: string;
}

export interface ProductRequirement {
  id: string;
  /** App-computed dedupe: buyer|category|description|awardLot. */
  identityKey: string;
  buyerCompanyId: string;
  awardLotId: string | null;
  categorySlug: string;
  description: string;
  specifications: Record<string, unknown>;
  quantity: number | null;      // null unless published — never invented
  unit: string | null;
  targetPrice: number | null;   // null unless published
  currency: string | null;
  targetDeliveryDate: string | null;
  demandClass: DemandClass;
  sourceId: string;
  createdAt: string;
  updatedAt: string;
}
export type NewProductRequirement = Omit<ProductRequirement, "id" | "createdAt" | "updatedAt">;

export interface ResearchTask {
  id: string;
  kind: "award_buyer_research";
  companyId: string | null;
  awardLotId: string | null;
  status: ResearchTaskStatus;
  payload: Record<string, unknown>;
  attempts: number;
  lastError: string | null;
  createdAt: string;
  updatedAt: string;
}


// ── Stage 3b: commercial opportunity pipeline ───────────────────────────

export type OpportunityStage =
  | "discovered" | "researching" | "qualified" | "contact_identified"
  | "contact_approved" | "outreach_ready" | "rfq_received" | "sourcing"
  | "supplier_matched" | "quotation_submitted" | "negotiation"
  | "purchase_order" | "won" | "lost";

export type OpportunityOrigin =
  | "contract_driven" | "independent_demand" | "vendor_registration" | "manual" | "email_reply";

export type ValueBasis = "rfq" | "quotation" | "published_price" | "manual_estimate";

export type RfqStatus = "received" | "in_preparation" | "responded" | "expired" | "withdrawn";

export type QuotationStatus =
  | "draft" | "submitted" | "under_negotiation" | "accepted" | "rejected" | "expired";

export interface CommercialOpportunity {
  id: string;
  brandId: string;
  buyerCompanyId: string;
  requirementId: string | null;
  awardLotId: string | null;
  registrationOpportunityId: string | null;
  primaryContactId: string | null;
  origin: OpportunityOrigin;
  stage: OpportunityStage;
  demandClass: DemandClass;
  /** OUR potential sales value — never an award/contract value. */
  estimatedValue: number | null;
  currency: string | null;
  /** Required whenever estimatedValue is set (DB CHECK enforces). */
  valueBasis: ValueBasis | null;
  estimatedQuantity: number | null;
  targetDeliveryDate: string | null;
  /** 0–100, explainable; capped by demand class (inferred ≤60, potential ≤40). */
  commercialFit: number | null;
  /** 0–1, evidence completeness — computed separately from fit. */
  confidence: number | null;
  scoreExplanation: Record<string, unknown>;
  nextAction: string | null;
  ownerUserId: string | null;
  humanDecisionAt: string | null;
  createdAt: string;
  updatedAt: string;
}
export type NewCommercialOpportunity = Omit<CommercialOpportunity,
  "id" | "createdAt" | "updatedAt" | "humanDecisionAt" | "commercialFit" |
  "confidence" | "scoreExplanation"> & {
  humanDecisionAt?: string | null;
  commercialFit?: number | null;
  confidence?: number | null;
  scoreExplanation?: Record<string, unknown>;
};
export type OpportunityPatch = Partial<Pick<CommercialOpportunity,
  "stage" | "demandClass" | "estimatedValue" | "currency" | "valueBasis" |
  "estimatedQuantity" | "targetDeliveryDate" | "commercialFit" | "confidence" |
  "scoreExplanation" | "nextAction" | "ownerUserId" | "primaryContactId" |
  "humanDecisionAt">>;

export interface OpportunityEvent {
  id: string;
  opportunityId: string;
  brandId: string;
  field: string;
  oldValue: string | null;
  newValue: string | null;
  actorId: string | null;
  createdAt: string;
}

export interface Rfq {
  id: string;
  opportunityId: string;
  brandId: string;
  receivedAt: string;
  reference: string | null;
  specifications: Record<string, unknown>;
  quantities: Record<string, unknown>;
  targetPrice: number | null;
  currency: string | null;
  responseDeadline: string | null;
  sourceId: string | null;
  status: RfqStatus;
  createdAt: string;
  updatedAt: string;
}
export type NewRfq = Omit<Rfq, "id" | "createdAt" | "updatedAt" | "status" | "receivedAt"> & {
  status?: RfqStatus;
  receivedAt?: string;
};

export interface Quotation {
  id: string;
  opportunityId: string;
  rfqId: string | null;
  brandId: string;
  items: Record<string, unknown>;
  totalAmount: number | null;
  currency: string | null;
  status: QuotationStatus;
  submittedAt: string | null;
  notes: string | null;
  createdAt: string;
  updatedAt: string;
}
export type NewQuotation = Omit<Quotation, "id" | "createdAt" | "updatedAt" | "status" | "submittedAt"> & {
  status?: QuotationStatus;
  submittedAt?: string | null;
};
export type QuotationPatch = Partial<Pick<Quotation, "items" | "totalAmount" | "currency" | "rfqId" | "notes">>;

export interface Order {
  id: string;
  brandId: string;
  opportunityId: string;
  value: number;
  currency: string;
  notes: string | null;
  closedAt: string;
  createdAt: string;
}
export type NewOrder = Omit<Order, "id" | "createdAt" | "closedAt"> & { closedAt?: string };

/** Commercial scoring component weights (design §9). Defaults in
 *  src/server/pipeline/scoring.ts; brands may override via
 *  scoringConfig.commercial (per-brand pattern). */
export interface CommercialWeights {
  demandEvidence: number;
  buyerCredibility: number;
  buyerAuthority: number;
  productMatch: number;
  quantityValue: number;
  buyerAccessibility: number;
  supplierAvailability: number;
  regulatoryFeasibility: number;
  shippingFeasibility: number;
  expectedMargin: number;
  timeSensitivity: number;
}


// ── Stage 3d: manufacturer capabilities & supplier matching ─────────────

/** Evidenced manufacturer attributes (all optional — only what the
 *  source actually states; nothing is inferred). */
export interface ManufacturerAttributes {
  factoryName?: string | null;
  factoryCountry?: string | null;         // ISO-3166 alpha-2
  certifications?: string[];              // e.g. ["ISO 9001","CE","SABS"]
  monthlyCapacity?: number | null;
  capacityUnit?: string | null;
  moq?: number | null;                    // minimum order quantity
  moqUnit?: string | null;
  leadTimeDays?: number | null;
  packaging?: string[] | null;
  shippingOptions?: string[];             // e.g. ["FOB","CIF","EXW","air","sea"]
  exportCountries?: string[];             // where they already ship
  priceIndication?: number | null;        // published price point only
  priceCurrency?: string | null;
  priceUnit?: string | null;
}

export interface ManufacturerCapability {
  id: string;
  companyId: string;
  categorySlug: string;
  attributes: ManufacturerAttributes;
  sourceId: string;
  createdAt: string;
  updatedAt: string;
}
export type NewManufacturerCapability =
  Omit<ManufacturerCapability, "id" | "createdAt" | "updatedAt">;

export type SupplierMatchStatus = "new" | "reviewed" | "dismissed" | "accepted";
export type PricePosition = "below_target" | "at_target" | "above_target" | "unknown";

export interface SupplierMatch {
  id: string;
  requirementId: string;
  manufacturerCompanyId: string;
  brandId: string;
  matchScore: number | null;              // 0–100, explainable
  matchExplanation: Record<string, unknown>;
  pricePosition: PricePosition | null;
  qualityNotes: string | null;
  complianceNotes: string | null;
  deliveryNotes: string | null;
  /** Human decision — preserved on every re-score. */
  status: SupplierMatchStatus;
  createdAt: string;
  updatedAt: string;
}
export type NewSupplierMatch = Omit<SupplierMatch, "id" | "createdAt" | "updatedAt" | "status"> & {
  status?: SupplierMatchStatus;
};
