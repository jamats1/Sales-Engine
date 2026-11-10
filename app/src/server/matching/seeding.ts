/**
 * Manufacturer seeding (Stage 3d) — manual entry and CSV import.
 *
 * China-first sourcing research enters the registry through here. Every
 * capability row is evidence-bound (sourceId required); the company is
 * deduped against the global registry by domain, then canonical
 * name+country. Nothing is fabricated: only the attributes the source
 * actually states are stored.
 */

import type {
  ManufacturerAttributes, ManufacturerCapability, Repository,
} from "@/server/db/types";
import { normalizeCompanyName } from "@/server/normalize/name";

export interface ManufacturerSeedRow {
  companyName: string;
  /** Optional but preferred — strongest dedupe signal. */
  website?: string | null;
  countryCode?: string | null;
  categorySlug: string;
  attributes?: ManufacturerAttributes;
}

function domainFromWebsite(website: string | null | undefined): string | null {
  if (!website) return null;
  const m = website.toLowerCase().replace(/^https?:\/\//, "").split(/[\/?#]/)[0];
  return m && m.includes(".") ? m.replace(/^www\./, "") : null;
}

/** Register one manufacturer capability. Returns the capability + whether
 *  the company was newly created. */
export async function registerManufacturerCapability(
  repo: Repository,
  row: ManufacturerSeedRow,
  sourceId: string,
): Promise<{ capability: ManufacturerCapability; companyCreated: boolean }> {
  if (!row.companyName?.trim()) throw new Error("companyName is required");
  if (!row.categorySlug?.trim()) throw new Error("categorySlug is required");
  const country = row.countryCode?.toUpperCase() ?? null;
  const domain = domainFromWebsite(row.website);

  let company = domain ? await repo.findCompanyByDomain(domain) : null;
  let created = false;
  if (!company) {
    const canonical = normalizeCompanyName(row.companyName);
    company = canonical ? await repo.findCompanyByNameCountry(canonical, country) : null;
  }
  if (!company) {
    company = await repo.insertCompany({
      canonicalName: normalizeCompanyName(row.companyName) || row.companyName.toLowerCase(),
      displayName: row.companyName.trim(),
      normalizedDomain: domain,
      website: row.website ?? null,
      countryCode: country, industry: null, description: null,
      buyerType: null, buyingSignal: null,
    });
    created = true;
  }
  const { capability } = await repo.upsertManufacturerCapability({
    companyId: company.id, categorySlug: row.categorySlug,
    attributes: row.attributes ?? {}, sourceId,
  });
  if (created) {
    await repo.upsertCompanyRole({ companyId: company.id, role: "manufacturer", sourceId });
  }
  return { capability, companyCreated: created };
}

/** Minimal CSV parser (quoted fields, commas, \r\n). */
export function parseCsv(text: string): string[][] {
  const rows: string[][] = [];
  let field = "";
  let row: string[] = [];
  let inQuotes = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i]!;
    if (inQuotes) {
      if (ch === '"') {
        if (text[i + 1] === '"') { field += '"'; i++; } else inQuotes = false;
      } else field += ch;
    } else if (ch === '"') inQuotes = true;
    else if (ch === ",") { row.push(field); field = ""; }
    else if (ch === "\n" || ch === "\r") {
      if (ch === "\r" && text[i + 1] === "\n") i++;
      row.push(field); field = "";
      if (row.some((c) => c.trim() !== "")) rows.push(row);
      row = [];
    } else field += ch;
  }
  row.push(field);
  if (row.some((c) => c.trim() !== "")) rows.push(row);
  return rows;
}

const splitList = (v: string | undefined) =>
  v ? v.split("|").map((s) => s.trim()).filter(Boolean) : undefined;
const num = (v: string | undefined) => {
  if (!v || v.trim() === "") return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
};

export interface CsvImportResult {
  imported: number;
  companiesCreated: number;
  errors: { row: number; error: string }[];
}

/**
 * Import manufacturer capabilities from CSV text.
 * Header columns (order-insensitive):
 *   company_name, website, country_code, category_slug, factory_country,
 *   certifications (| list), monthly_capacity, capacity_unit, moq, moq_unit,
 *   lead_time_days, packaging (|), shipping_options (|), export_countries (|),
 *   price_indication, price_currency, price_unit
 * Unknown categories are rejected (never invent categories). Bad rows are
 * collected, not fatal.
 */
export async function importManufacturerCsv(
  repo: Repository,
  csvText: string,
  sourceId: string,
): Promise<CsvImportResult> {
  const rows = parseCsv(csvText);
  if (!rows.length) return { imported: 0, companiesCreated: 0, errors: [] };
  const header = rows[0]!.map((h) => h.trim().toLowerCase());
  const col = (r: string[], name: string) => {
    const i = header.indexOf(name);
    return i >= 0 ? r[i]?.trim() : undefined;
  };
  const categories = new Set((await repo.listProductCategories(true)).map((c) => c.slug));

  const result: CsvImportResult = { imported: 0, companiesCreated: 0, errors: [] };
  for (let i = 1; i < rows.length; i++) {
    const r = rows[i]!;
    try {
      const categorySlug = col(r, "category_slug") ?? "";
      if (!categories.has(categorySlug)) {
        throw new Error(`unknown category_slug "${categorySlug}"`);
      }
      const attributes: ManufacturerAttributes = {
        factoryCountry: col(r, "factory_country")?.toUpperCase() ?? null,
        certifications: splitList(col(r, "certifications")) ?? [],
        monthlyCapacity: num(col(r, "monthly_capacity")),
        capacityUnit: col(r, "capacity_unit") ?? null,
        moq: num(col(r, "moq")),
        moqUnit: col(r, "moq_unit") ?? null,
        leadTimeDays: num(col(r, "lead_time_days")),
        packaging: splitList(col(r, "packaging")) ?? null,
        shippingOptions: splitList(col(r, "shipping_options")) ?? [],
        exportCountries: (splitList(col(r, "export_countries")) ?? []).map((c) => c.toUpperCase()),
        priceIndication: num(col(r, "price_indication")),
        priceCurrency: col(r, "price_currency") ?? null,
        priceUnit: col(r, "price_unit") ?? null,
      };
      const { companyCreated } = await registerManufacturerCapability(repo, {
        companyName: col(r, "company_name") ?? "",
        website: col(r, "website") ?? null,
        countryCode: col(r, "country_code") ?? null,
        categorySlug,
        attributes,
      }, sourceId);
      result.imported += 1;
      if (companyCreated) result.companiesCreated += 1;
    } catch (err) {
      result.errors.push({ row: i + 1, error: err instanceof Error ? err.message : String(err) });
    }
  }
  return result;
}
