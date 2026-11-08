SOLE Y + HUANDA
AI Sales Engine
FINAL PRODUCT REQUIREMENTS DOCUMENT  |  VERSION 2.0  |  09 NOVEMBER 2026
Master specification for Kimi / Cursor development. One multi-brand application, global-ready architecture, Africa-first Soley execution, worldwide Huanda wholesale discovery.
[Heading 1] 1. Executive summary
Build an internal, production-oriented B2B prospect research and sales operating system for Soley B2B (soleyb2b.com) and Huanda Shop (huanda.shop). The application discovers legitimate companies, evaluates sourcing or wholesale fit using cited evidence, stores company and contact records, and later supports compliant outreach, reply processing, RFQs, CRM and analytics. It must not fabricate companies, contacts, buyer intent or email-verification status.
Immediate delivery boundary: Sprint 0 (foundation) and Sprint 1 (real company discovery). Do not implement automated email sending, campaigns, inbox AI or RFQ workflow until approved in later sprints.
[Heading 1] 2. Brands and go-to-market strategy
Both brands use a shared platform and infrastructure, but must have isolated prospect lists, scoring configurations, templates, users/permissions where needed, and future campaign/suppression policies. Cross-brand sharing must be deliberate and auditable.
[Heading 1] 3. Outcomes and KPIs
Primary Sprint 1 milestone: 100 unique, real, relevant companies stored with company website, brand assignment, geography, niche, and traceable source evidence. This is a research target, not a promise of 100 verified emails.
Each lead receives an explainable fit score and confidence score. Every evidence-backed assertion links to its source URL and capture timestamp.
Report discovery funnel: found, accepted, duplicate, rejected, needs review, contact found, contact verified (future).
Later outreach target: up to 100 new emails/day per approved campaign plan, conditional on sender authentication, Hostinger limits, provider policies and deliverability performance.
Long-term business metric: qualified RFQs and sales opportunities, not scraped-record counts or open rates.
[Heading 1] 4. Personas and permissions
Owner/Admin: manage brands, settings, sources, imports, AI provider, API budgets and user access.
Researcher: create discovery jobs, review evidence, approve/reject companies, annotate records.
Sales operator (future): review approved prospects, run permitted campaigns, classify replies and manage RFQs.
Default security: all application data is private and tenant/brand scoped, with server-side authorization and Supabase row-level security.
[Heading 1] 5. Full product roadmap
[Heading 1] 6. Sprint 0 requirements: foundation
Initialize Next.js App Router, TypeScript strict mode, Tailwind CSS, shadcn/ui, ESLint, Prettier, tests and environment validation.
Create a private GitHub repository with main/develop branches, pull-request checks and documented local setup. Local-first development; production deployment to Hostinger later after validation.
Set up Supabase Postgres, authentication and row-level security; generate and commit migrations, not secrets.
Create two seeded brands: Soley B2B and Huanda Shop, each with its own target industries, regions and scoring configuration.
Implement protected app shell: login, dashboard, brand switcher, Companies, Discovery Jobs, Sources, Review Queue, Settings. Empty states must be honest.
Implement background job architecture with idempotency, retries, timeouts, audit trail and rate limits. Choose a durable worker strategy suitable for later VPS deployment.
Separate development, staging and production environment variables; secrets server-side only. Never expose service-role keys in client bundles.
[Heading 1] 7. Sprint 1 requirements: lead discovery
[Heading 2] 7.1 Search and discovery
User selects brand, geography (country/region/worldwide), niche, buyer type and target count. Geography must be stored as normalized ISO country codes and optional regions, not hard-coded to Africa.
Search legitimate sources using configurable providers, licensed APIs, company directories and publicly accessible pages where permitted. Observe robots rules, terms, quotas and privacy requirements.
Do not pretend to have a 100-million-company database. If a provider key or data source is unavailable, expose a clear setup requirement and support CSV import as a fallback.
Collect company name, canonical website, domain, country, industry, company description, discovery source, evidence URL, captured date, and optional buying signal.
For Huanda prioritize retail chains, homeware distributors, e-commerce sellers, importers and private-label brands. For Soley prioritize industrial end users, technical distributors and procurement organizations.
[Heading 2] 7.2 Data quality and scoring
Normalize domains, names and countries; deduplicate by canonical domain and verified identity signals. Keep merges reversible and log decisions.
AI extracts only claims supported by the retrieved page; preserve snippets/structured evidence, source URL and extraction timestamp. No invented contact details.
Calculate configurable brand-specific 0–100 fit score with breakdown: industry 30, buyer role/type 25, sourcing relevance 20, buying signal 15, geography 10. Separate confidence score from fit.
Flag stale evidence, conflicting country/industry, inaccessible websites, generic directories, and uncertain entities for manual review.
Human approval state: new, needs_review, approved, rejected. A company may be relevant to both brands but should have separate brand-specific evaluations.
[Heading 2] 7.3 User interface
Dashboard shows source coverage, accepted records, duplicates, jobs completed/failed, brand breakdown and cost/usage.
Discovery Jobs screen supports filters, target count, job start, progress, errors, retries and job history.
Company table supports search, sorting, filters, bulk review, evidence link, score explanation, CSV import/export.
Company detail shows canonical identity, company description, all sources, AI assertions, fit scores, review actions and edit history.
[Heading 1] 8. Database model (minimum)
Indexes: domain and brand/company uniqueness; discovery job status and timestamps; country, industry, approval state. Use database constraints and RLS, not client-side filters alone.
[Heading 1] 9. Architecture and integrations
Browser → Next.js App Router UI → authenticated server actions/API → Supabase Postgres + Auth. Discovery jobs → durable queue/worker → configured search provider → permitted fetch/parser → AI extraction and evidence validation → canonicalization/deduplication → brand fit scoring → review queue. Store provider credentials in server-side secret management. Use provider adapters to swap Kimi, DeepSeek or search APIs without rewriting business logic.
Hostinger remains the intended future deployment destination, but hosting plan type and background worker support must be confirmed before choosing the final production topology. Local development must not depend on VPS access.
[Heading 1] 10. Security, legal and responsible collection
Honor robots.txt and site terms; do not bypass logins, CAPTCHAs, paywalls or technical access restrictions. REA may inspect authorized UI behavior only.
Avoid collecting unnecessary personal information. Provide source provenance, correction/deletion workflows, retention settings and applicable privacy-law review.
No automatic sending in Sprint 0/1. Later outreach requires SPF/DKIM/DMARC checks, Hostinger policy review, unsubscribe handling, suppression and appropriate legal basis.
Enforce quotas, concurrency limits, provider spend ceilings and per-source throttling. Log job outcomes without leaking secrets.
Use RLS, least-privilege service credentials, server-side input validation, encrypted transport, backups and audit logs.
[Heading 1] 11. Acceptance criteria and test plan
Fresh clone starts locally using documented setup and migrations, with no manual database editing.
Unauthenticated users cannot access application data; cross-brand access tests prove isolation.
Create a discovery job for each brand with distinct filters, then review its status and source evidence.
Import a CSV and run discovery twice: duplicates do not create extra canonical company rows; job results remain traceable.
100 unique, genuine companies can be accepted across the two brands, with working website and evidence links. The milestone fails if records are fabricated or source links cannot be traced.
Scores are reproducible from stored input/configuration; unknown facts remain unknown.
Provider failures, quotas, timeouts and malformed pages yield visible errors, retries or needs-review status without crashing the app.
Unit tests for normalization, dedupe, score calculation and brand isolation; integration tests for job lifecycle and RLS; basic end-to-end test for login → discovery → review → export.
No email automation, fake verification badge or unapproved external sending appears in the Sprint 1 deliverable.
[Heading 1] 12. Implementation sequence for Kimi
[Heading 1] 13. Required Kimi deliverables
Source code and GitHub-ready repository with clean commits.
Supabase SQL migrations, RLS policies, seed data for both brands and schema diagram.
README with Windows PowerShell setup, env.example, local commands, tests and deployment prerequisites.
Working Sprint 0/1 UI and actual discovery pipeline with provider adapter and CSV import.
Evidence-backed 100-company output with counts by brand and clear exceptions where sources are unavailable.
Test output, known limitations, costs, API dependencies, and a short demo walkthrough.
A backlog for Sprints 2–5, without implementing those sprints.
[Heading 1] 14. Out of scope for now
No email sending, email warmup automation, SMTP integration, inbox reading, reply classification, RFQ quotation engine, scraping of gated services, unauthorized Explee backend replication, multi-tenant SaaS billing, public signup or cosmetic-only dashboards.
[Heading 1] 15. Budget and risk controls
Prefer free tiers and existing tools for development, but do not assume production prospect discovery, AI, contact verification or outbound email are free. Provide a cost estimate by provider before enabling paid APIs. Add usage ceilings, cost per researched company, and source success rates to the dashboard. The main risks are weak lead relevance, blocked sources, fabricated AI claims, provider costs, domain reputation, and premature scope expansion.
[Heading 1] 16. Exact execution instruction to Kimi
Treat this PRD as the source of truth. Implement Sprint 0 and Sprint 1 only. Start by auditing the existing repository and environment, then propose a short execution plan and build in small tested increments. Use Next.js + Supabase, no Sanity. Build locally on Windows first, use GitHub, and keep deployment compatible with a future Hostinger environment. One shared application for Soley B2B and Huanda Shop, strict brand-level data isolation, worldwide geography model, Africa-first Soley prospecting, global wholesale targeting for Huanda. Never fabricate companies, emails, sources or test results. Stop and ask only when a missing credential or decision truly blocks implementation. At completion, provide working code, migration files, test evidence, setup commands, and 100 genuine source-backed company records across both brands. Do not proceed to email automation without explicit approval.
--- TABLE ---
Brand | Initial positioning | Initial geography | Ideal buyers
Soley B2B | China industrial sourcing, OEM/ODM, QC, logistics | Africa first; globally configurable | Engineering labs, manufacturers, utilities, mines, distributors, hospitals
Huanda Shop | Home organization, no-drill storage, homeware, wholesale and private label | UK, Ireland, Europe; globally configurable | Retailers, distributors, e-commerce brands, importers, hospitality buyers
--- TABLE ---
Stage | Capabilities | Release boundary
Sprint 0 | Repository, Next.js UI, Supabase Auth/Postgres/RLS, environments, CI, brand workspaces, job scaffolding | BUILD NOW
Sprint 1 | Discovery sources, company normalization, dedupe, source evidence, brand fit scoring, review UI, CSV import/export | BUILD NOW
Sprint 2 | Decision-maker research, contact provenance, lawful enrichment, verification statuses, suppression registry | LATER
Sprint 3 | Email drafts, approvals, sender checks, rate limits, unsubscribe, bounce handling, campaigns | LATER
Sprint 4 | Reply ingestion, AI classification, hot-lead notifications, follow-up workflows | LATER
Sprint 5 | CRM, RFQs, quotation pipeline, conversion analytics, automation optimization | LATER
--- TABLE ---
Entity | Essential fields / rules
brands | id, slug, name, domain, active, target_config JSONB
profiles / memberships | user_id, brand_id, role; RLS per membership
companies | id, canonical_name, normalized_domain unique where known, website, country_code, industry, created_at
brand_companies | brand_id, company_id unique pair, status, fit_score, confidence, score_explanation
sources | id, provider, source_url, accessed_at, title, source_type, usage_rights
company_evidence | company_id, source_id, claim_type, claim_text, excerpt, observed_at, confidence
discovery_jobs | id, brand_id, filters JSONB, status, requested_count, found_count, accepted_count, error, timestamps
job_results | job_id, company_id, outcome, reason; unique/idempotent
audit_events | actor_id, brand_id, entity, entity_id, action, metadata, timestamp
contacts (future) | company_id, name, role, email, provenance, verification_state, privacy_status
campaigns/messages/RFQs (future) | Separate schema migrations in later sprints; do not build yet
--- TABLE ---
Order | Deliverable | Definition of done
1 | Repository and architecture | README, folder structure, ADRs, env.example, dependency install
2 | Supabase schema and RLS | Versioned migrations, seeds, tested policies
3 | Authenticated UI | Brand switcher, protected pages, honest empty states
4 | Discovery provider abstraction | At least one configured legal source adapter and CSV import
5 | Data quality pipeline | Canonicalization, dedupe, evidence, brand fit scoring
6 | Review and export | Functional table, detail pages, approve/reject, CSV export
7 | Verification | Tests, screenshots, actual 100-company research run, documented limits