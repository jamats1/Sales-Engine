/**
 * Global Country Registry (Phase F Block 2).
 *
 * Configuration-driven worldwide coverage for supplier registration
 * intelligence. There is NO hardcoded country whitelist: any valid ISO-3166
 * alpha-2 code resolves to an entry — countries without curated data get a
 * synthesized "unresearched" entry whose eligibility facts are all null
 * (UNKNOWN), so the eligibility engine can never invent eligibility for a
 * country nobody has researched.
 *
 * What lives here vs. what lives on the opportunity record:
 *  - Registry: identity (ISO code, name, region), which jurisdiction levels
 *    exist in the country, and official research starting points (portal URLs).
 *  - Opportunity record (supplier_registration_opportunities): the actual
 *    foreign-supplier eligibility facts, each backed by evidence.
 *
 * Registry eligibility facts (foreignSupplierEligible, localIncorporationRequired,
 * localRepresentativeRequired, localTaxRegistrationRequired) are FALLBACKS used
 * only when the opportunity record itself has null for that field. They are null
 * here until a human or an authorized provider verifies them — every curated
 * entry ships with nulls on purpose. researchSources are starting points for
 * manual research, not assertions; `factsVerifiedAt` stays null until verified.
 */

import type { RegistrationJurisdiction, RegistrationRegion } from "@/server/db/types";

export interface CountryResearchSource {
  label: string;
  url: string;
}

export interface CountryRegistryEntry {
  /** ISO-3166 alpha-2, uppercase. "XX" = multilateral / cross-border institution. */
  isoCode: string;
  /** null for unresearched fallback entries (name unknown, not guessed). */
  name: string | null;
  /** null for unresearched fallback entries. */
  region: RegistrationRegion | null;
  /** Jurisdiction levels that exist in this country's procurement landscape. */
  jurisdictions: RegistrationJurisdiction[];
  /** Fallback eligibility facts — null = UNKNOWN (default; never guessed). */
  foreignSupplierEligible: boolean | null;
  localIncorporationRequired: boolean | null;
  localRepresentativeRequired: boolean | null;
  localTaxRegistrationRequired: boolean | null;
  /** Country-level registration requirement labels known from research. */
  registrationRequirements: string[];
  /** Official starting points for manual research (not verified claims). */
  researchSources: CountryResearchSource[];
  /** ISO timestamp of last human/provider verification of the facts above. */
  factsVerifiedAt: string | null;
  notes: string | null;
}

/**
 * Complete ISO 3166-1 alpha-2 officially assigned codes (249 entries).
 * Membership — not formatting — decides validity. Application-specific code
 * "XX" (multilateral institutions) is handled separately below; it is NOT an
 * ISO code. Exceptionally/transitionally reserved codes (e.g. UK, AN, EU)
 * are NOT officially assigned and are rejected.
 */
export const ISO3166_ALPHA2: ReadonlySet<string> = new Set([
  "AD", "AE", "AF", "AG", "AI", "AL", "AM", "AO", "AQ", "AR", "AS", "AT", "AU", "AW", "AX", "AZ",
  "BA", "BB", "BD", "BE", "BF", "BG", "BH", "BI", "BJ", "BL", "BM", "BN", "BO", "BQ", "BR", "BS", "BT", "BV", "BW", "BY", "BZ",
  "CA", "CC", "CD", "CF", "CG", "CH", "CI", "CK", "CL", "CM", "CN", "CO", "CR", "CU", "CV", "CW", "CX", "CY", "CZ",
  "DE", "DJ", "DK", "DM", "DO", "DZ",
  "EC", "EE", "EG", "EH", "ER", "ES", "ET",
  "FI", "FJ", "FK", "FM", "FO", "FR",
  "GA", "GB", "GD", "GE", "GF", "GG", "GH", "GI", "GL", "GM", "GN", "GP", "GQ", "GR", "GS", "GT", "GU", "GW", "GY",
  "HK", "HM", "HN", "HR", "HT", "HU",
  "ID", "IE", "IL", "IM", "IN", "IO", "IQ", "IR", "IS", "IT",
  "JE", "JM", "JO", "JP",
  "KE", "KG", "KH", "KI", "KM", "KN", "KP", "KR", "KW", "KY", "KZ",
  "LA", "LB", "LC", "LI", "LK", "LR", "LS", "LT", "LU", "LV", "LY",
  "MA", "MC", "MD", "ME", "MF", "MG", "MH", "MK", "ML", "MM", "MN", "MO", "MP", "MQ", "MR", "MS", "MT", "MU", "MV", "MW", "MX", "MY", "MZ",
  "NA", "NC", "NE", "NF", "NG", "NI", "NL", "NO", "NP", "NR", "NU", "NZ",
  "OM",
  "PA", "PE", "PF", "PG", "PH", "PK", "PL", "PM", "PN", "PR", "PS", "PT", "PW", "PY",
  "QA",
  "RE", "RO", "RS", "RU", "RW",
  "SA", "SB", "SC", "SD", "SE", "SG", "SH", "SI", "SJ", "SK", "SL", "SM", "SN", "SO", "SR", "SS", "ST", "SV", "SX", "SY", "SZ",
  "TC", "TD", "TF", "TG", "TH", "TJ", "TK", "TL", "TM", "TN", "TO", "TR", "TT", "TV", "TW", "TZ",
  "UA", "UG", "UM", "US", "UY", "UZ",
  "VA", "VC", "VE", "VG", "VI", "VN", "VU",
  "WF", "WS",
  "YE", "YT",
  "ZA", "ZM", "ZW",
]);

/** Application-specific identifier for multilateral institutions (not ISO). */
export const MULTILATERAL_CODE = "XX";

/** True when the code is a valid registry key: an assigned ISO-3166 alpha-2
 *  code, or the application-specific multilateral identifier. */
export function isValidRegistryCode(isoCode: string): boolean {
  const code = isoCode.trim().toUpperCase();
  return code === MULTILATERAL_CODE || ISO3166_ALPHA2.has(code);
}

/** Curated entries. Facts are null (unknown) until verified — only identity,
 *  structure and research starting points are curated. */
const CURATED: CountryRegistryEntry[] = [
  // ── Africa-first research priorities (Soley) ──────────────────────────
  {
    isoCode: "ZA", name: "South Africa", region: "africa",
    jurisdictions: ["national", "state_province", "municipal", "soe", "institutional"],
    foreignSupplierEligible: null, localIncorporationRequired: null,
    localRepresentativeRequired: null, localTaxRegistrationRequired: null,
    registrationRequirements: [],
    researchSources: [
      { label: "National Treasury eTenders", url: "https://www.etenders.gov.za/" },
      { label: "Central Supplier Database (CSD)", url: "https://secure.csd.gov.za/" },
    ],
    factsVerifiedAt: null, notes: "CSD registration is the national baseline; SOE portals (Eskom, Transnet) are separate.",
  },
  {
    isoCode: "ZW", name: "Zimbabwe", region: "africa",
    jurisdictions: ["national", "municipal", "soe", "institutional"],
    foreignSupplierEligible: null, localIncorporationRequired: null,
    localRepresentativeRequired: null, localTaxRegistrationRequired: null,
    registrationRequirements: [],
    researchSources: [
      { label: "PRAZ eGP portal", url: "https://egp.praz.org.zw/" },
    ],
    factsVerifiedAt: null, notes: "PRAZ registration categories vary by supplier class — verify foreign-supplier path.",
  },
  {
    isoCode: "KE", name: "Kenya", region: "africa",
    jurisdictions: ["national", "state_province", "municipal", "soe", "institutional"],
    foreignSupplierEligible: null, localIncorporationRequired: null,
    localRepresentativeRequired: null, localTaxRegistrationRequired: null,
    registrationRequirements: [],
    researchSources: [
      { label: "Public Procurement Information Portal", url: "https://tenders.go.ke/" },
    ],
    factsVerifiedAt: null, notes: "County governments procure independently — 47 county portals.",
  },
  {
    isoCode: "NG", name: "Nigeria", region: "africa",
    jurisdictions: ["national", "state_province", "municipal", "soe", "institutional"],
    foreignSupplierEligible: null, localIncorporationRequired: null,
    localRepresentativeRequired: null, localTaxRegistrationRequired: null,
    registrationRequirements: [],
    researchSources: [
      { label: "Bureau of Public Procurement", url: "https://www.bpp.gov.ng/" },
    ],
    factsVerifiedAt: null, notes: null,
  },
  {
    isoCode: "GH", name: "Ghana", region: "africa",
    jurisdictions: ["national", "municipal", "soe", "institutional"],
    foreignSupplierEligible: null, localIncorporationRequired: null,
    localRepresentativeRequired: null, localTaxRegistrationRequired: null,
    registrationRequirements: [],
    researchSources: [
      { label: "Ghana Electronic Procurement System (GHANEPS)", url: "https://ghaneps.gov.gh/" },
      { label: "Public Procurement Authority", url: "https://ppa.gov.gh/" },
    ],
    factsVerifiedAt: null, notes: null,
  },
  {
    isoCode: "TZ", name: "Tanzania", region: "africa",
    jurisdictions: ["national", "municipal", "soe", "institutional"],
    foreignSupplierEligible: null, localIncorporationRequired: null,
    localRepresentativeRequired: null, localTaxRegistrationRequired: null,
    registrationRequirements: [],
    researchSources: [
      { label: "Public Procurement Regulatory Authority", url: "https://www.ppra.go.tz/" },
    ],
    factsVerifiedAt: null, notes: null,
  },
  {
    isoCode: "BW", name: "Botswana", region: "africa",
    jurisdictions: ["national", "municipal", "soe", "institutional"],
    foreignSupplierEligible: null, localIncorporationRequired: null,
    localRepresentativeRequired: null, localTaxRegistrationRequired: null,
    registrationRequirements: [],
    researchSources: [
      { label: "Public Procurement Regulatory Authority", url: "https://www.ppra.org.bw/" },
    ],
    factsVerifiedAt: null, notes: null,
  },
  {
    isoCode: "NA", name: "Namibia", region: "africa",
    jurisdictions: ["national", "municipal", "soe", "institutional"],
    foreignSupplierEligible: null, localIncorporationRequired: null,
    localRepresentativeRequired: null, localTaxRegistrationRequired: null,
    registrationRequirements: [],
    researchSources: [
      { label: "Central Procurement Board of Namibia", url: "https://cpb.org.na/" },
    ],
    factsVerifiedAt: null, notes: null,
  },
  {
    isoCode: "MZ", name: "Mozambique", region: "africa",
    jurisdictions: ["national", "state_province", "municipal", "institutional"],
    foreignSupplierEligible: null, localIncorporationRequired: null,
    localRepresentativeRequired: null, localTaxRegistrationRequired: null,
    registrationRequirements: [], researchSources: [],
    factsVerifiedAt: null, notes: null,
  },
  {
    isoCode: "ZM", name: "Zambia", region: "africa",
    jurisdictions: ["national", "municipal", "soe", "institutional"],
    foreignSupplierEligible: null, localIncorporationRequired: null,
    localRepresentativeRequired: null, localTaxRegistrationRequired: null,
    registrationRequirements: [],
    researchSources: [
      { label: "Zambia Public Procurement Authority", url: "https://www.zppa.org.zm/" },
    ],
    factsVerifiedAt: null, notes: null,
  },
  // ── Major global markets (Huanda international + Soley global) ────────
  {
    isoCode: "GB", name: "United Kingdom", region: "europe",
    jurisdictions: ["national", "municipal", "institutional"],
    foreignSupplierEligible: null, localIncorporationRequired: null,
    localRepresentativeRequired: null, localTaxRegistrationRequired: null,
    registrationRequirements: [],
    researchSources: [
      { label: "Find a Tender Service", url: "https://www.find-tender.service.gov.uk/" },
      { label: "Contracts Finder", url: "https://www.contractsfinder.service.gov.uk/" },
    ],
    factsVerifiedAt: null, notes: "England/high-value via FTS; below-threshold via Contracts Finder.",
  },
  {
    isoCode: "IE", name: "Ireland", region: "europe",
    jurisdictions: ["national", "municipal", "institutional"],
    foreignSupplierEligible: null, localIncorporationRequired: null,
    localRepresentativeRequired: null, localTaxRegistrationRequired: null,
    registrationRequirements: [],
    researchSources: [
      { label: "eTenders (Office of Government Procurement)", url: "https://www.etenders.gov.ie/" },
    ],
    factsVerifiedAt: null, notes: null,
  },
  {
    isoCode: "DE", name: "Germany", region: "europe",
    jurisdictions: ["national", "state_province", "municipal", "institutional"],
    foreignSupplierEligible: null, localIncorporationRequired: null,
    localRepresentativeRequired: null, localTaxRegistrationRequired: null,
    registrationRequirements: [],
    researchSources: [
      { label: "Bund: service.bund.de", url: "https://www.service.bund.de/" },
      { label: "TED (EU-wide)", url: "https://ted.europa.eu/" },
    ],
    factsVerifiedAt: null, notes: "Länder run their own Vergabe platforms — 16 state portals.",
  },
  {
    isoCode: "FR", name: "France", region: "europe",
    jurisdictions: ["national", "state_province", "municipal", "institutional"],
    foreignSupplierEligible: null, localIncorporationRequired: null,
    localRepresentativeRequired: null, localTaxRegistrationRequired: null,
    registrationRequirements: [],
    researchSources: [
      { label: "Marchés publics (PLACE)", url: "https://www.marches-publics.gouv.fr/" },
    ],
    factsVerifiedAt: null, notes: null,
  },
  {
    isoCode: "NL", name: "Netherlands", region: "europe",
    jurisdictions: ["national", "municipal", "institutional"],
    foreignSupplierEligible: null, localIncorporationRequired: null,
    localRepresentativeRequired: null, localTaxRegistrationRequired: null,
    registrationRequirements: [],
    researchSources: [
      { label: "Tenderned", url: "https://www.tenderned.nl/" },
    ],
    factsVerifiedAt: null, notes: null,
  },
  {
    isoCode: "US", name: "United States", region: "north_america",
    jurisdictions: ["national", "state_province", "municipal", "institutional"],
    foreignSupplierEligible: null, localIncorporationRequired: null,
    localRepresentativeRequired: null, localTaxRegistrationRequired: null,
    registrationRequirements: [],
    researchSources: [
      { label: "SAM.gov (federal entity registration)", url: "https://sam.gov/" },
    ],
    factsVerifiedAt: null, notes: "Foreign entities need NCAGE + UEI before SAM registration (per SAM.gov guidance — verify).",
  },
  {
    isoCode: "AE", name: "United Arab Emirates", region: "middle_east",
    jurisdictions: ["national", "municipal", "soe", "institutional"],
    foreignSupplierEligible: null, localIncorporationRequired: null,
    localRepresentativeRequired: null, localTaxRegistrationRequired: null,
    registrationRequirements: [], researchSources: [],
    factsVerifiedAt: null, notes: "Federal + emirate-level registers (Abu Dhabi, Dubai separate).",
  },
  {
    isoCode: "IN", name: "India", region: "asia",
    jurisdictions: ["national", "state_province", "municipal", "soe", "institutional"],
    foreignSupplierEligible: null, localIncorporationRequired: null,
    localRepresentativeRequired: null, localTaxRegistrationRequired: null,
    registrationRequirements: [],
    researchSources: [
      { label: "Government e-Marketplace (GeM)", url: "https://gem.gov.in/" },
      { label: "Central Public Procurement Portal", url: "https://eprocure.gov.in/" },
    ],
    factsVerifiedAt: null, notes: null,
  },
  {
    isoCode: "BR", name: "Brazil", region: "south_america",
    jurisdictions: ["national", "state_province", "municipal", "institutional"],
    foreignSupplierEligible: null, localIncorporationRequired: null,
    localRepresentativeRequired: null, localTaxRegistrationRequired: null,
    registrationRequirements: [],
    researchSources: [
      { label: "Compras.gov.br (federal)", url: "https://www.compras.gov.br/" },
    ],
    factsVerifiedAt: null, notes: null,
  },
  {
    isoCode: "JP", name: "Japan", region: "asia",
    jurisdictions: ["national", "state_province", "municipal", "institutional"],
    foreignSupplierEligible: null, localIncorporationRequired: null,
    localRepresentativeRequired: null, localTaxRegistrationRequired: null,
    registrationRequirements: [], researchSources: [],
    factsVerifiedAt: null, notes: null,
  },
  {
    isoCode: "CN", name: "China", region: "asia",
    jurisdictions: ["national", "state_province", "municipal", "institutional"],
    foreignSupplierEligible: null, localIncorporationRequired: null,
    localRepresentativeRequired: null, localTaxRegistrationRequired: null,
    registrationRequirements: [],
    researchSources: [
      { label: "中国政府采购网 (central government procurement)", url: "http://www.ccgp.gov.cn/" },
    ],
    factsVerifiedAt: null, notes: "Home market of both brands — domestic registration paths differ from export markets.",
  },
  // ── Multilateral institutions (cross-border, not a country) ───────────
  {
    isoCode: "XX", name: "Multilateral institutions", region: "multilateral",
    jurisdictions: ["multilateral"],
    foreignSupplierEligible: null, localIncorporationRequired: null,
    localRepresentativeRequired: null, localTaxRegistrationRequired: null,
    registrationRequirements: [],
    researchSources: [
      { label: "UN Global Marketplace (UNGM)", url: "https://www.ungm.org/" },
      { label: "TED (EU institutions)", url: "https://ted.europa.eu/" },
      { label: "African Development Bank — procurement", url: "https://www.afdb.org/en/about-us/corporate-procurement" },
      { label: "World Bank — procurement notices", url: "https://www.worldbank.org/en/about/corporate-procurement" },
    ],
    factsVerifiedAt: null,
    notes: "Multilateral bodies typically accept international suppliers; local-incorporation rules do not apply (no territory). Verify per institution.",
  },
];

const BY_CODE = new Map(CURATED.map((e) => [e.isoCode, e]));

/** All curated entries (the prioritized coverage set — not a whitelist). */
export function listCountryRegistry(): CountryRegistryEntry[] {
  return CURATED.slice();
}

/**
 * Resolve any valid registry code to an entry.
 *  - Curated country → its entry.
 *  - Valid assigned ISO code without curated data → synthesized "unresearched"
 *    entry with every fact null. Worldwide coverage: configuration + manual
 *    research can support ANY country without a provider adapter.
 *  - "XX" → the multilateral entry (application-specific, not an ISO code).
 *  - Unassigned/invalid codes → null (caller must reject the input).
 */
export function getCountryEntry(isoCode: string): CountryRegistryEntry | null {
  const code = isoCode.trim().toUpperCase();
  if (!isValidRegistryCode(code)) return null;
  const curated = BY_CODE.get(code);
  if (curated) return curated;
  return {
    isoCode: code, name: null, region: null, jurisdictions: [],
    foreignSupplierEligible: null, localIncorporationRequired: null,
    localRepresentativeRequired: null, localTaxRegistrationRequired: null,
    registrationRequirements: [], researchSources: [],
    factsVerifiedAt: null,
    notes: "No curated data — support this country via configuration and manual research.",
  };
}

/** True when the country has curated research data (vs. synthesized fallback). */
export function isCountryCurated(isoCode: string): boolean {
  return BY_CODE.has(isoCode.trim().toUpperCase());
}

/** Count sanity guard: ISO 3166-1 currently has 249 officially assigned alpha-2 codes. */
if (ISO3166_ALPHA2.size !== 249) {
  throw new Error(`ISO-3166 registry corrupted: expected 249 codes, got ${ISO3166_ALPHA2.size}`);
}
