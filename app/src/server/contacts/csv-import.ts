import Papa from "papaparse";
import ExcelJS from "exceljs";
import { countryToCode } from "@/server/discovery/providers/csv";
import { normalizeCompanyName, identityKey, normalizePersonName } from "@/server/normalize/name";
import { isGenericPlatformDomain, normalizeDomain, normalizeWebsite } from "@/server/normalize/domain";
import { isValidCountryCode } from "@/lib/countries";
import type { Repository } from "@/server/db/types";

/**
 * Bulk contact-list import (PRD §6 Mode B / master brief §6): the user's
 * own existing audience, not an AI-discovered one. Deliberately skips the
 * discovery pipeline's website-fetch + fit-scoring step (scoreAndLink in
 * jobs/pipeline.ts) - these are contacts the user already chose to
 * target, not unknown companies needing AI qualification. Column
 * recognition mirrors parseCompanyCsv in discovery/providers/csv.ts:
 * flexible, case-insensitive common header names; unrecognised columns
 * are ignored rather than requiring a manual mapping step. Accepts
 * either a CSV file or a real .xlsx workbook (the npm-published `xlsx`
 * package has known, unpatched prototype-pollution/ReDoS CVEs - exceljs
 * has no such advisories and is actively maintained, so that's the one
 * parsing files uploaded by any brand editor here).
 */

function pick(row: Record<string, string>, keys: string[]): string | null {
  for (const k of keys) {
    for (const actual of Object.keys(row)) {
      if (actual.trim().toLowerCase().replace(/\s+/g, "_") === k) {
        const v = row[actual]?.trim();
        if (v) return v;
      }
    }
  }
  return null;
}

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export interface ContactImportRowResult {
  row: number; // 1-based, matching the spreadsheet's own row numbers (header = row 1)
  outcome: "created" | "duplicate_skipped" | "error";
  reason: string | null;
  fullName: string | null;
  email: string | null;
  companyName: string | null;
}

export interface ContactImportResult {
  total: number;
  created: number;
  duplicateSkipped: number;
  errors: number;
  rows: ContactImportRowResult[];
}

interface ParsedRow {
  row: number;
  fullName: string | null;
  email: string | null;
  companyName: string | null;
  website: string | null;
  countryCode: string | null;
  role: string | null;
  department: string | null;
  phone: string | null;
  profileUrl: string | null;
}

function recordsToRows(records: Record<string, string>[]): ParsedRow[] {
  return records.map((row, i) => ({
    row: i + 2, // +1 for 1-based, +1 for the header row
    fullName: pick(row, ["full_name", "name", "contact_name", "contact"]),
    email: pick(row, ["email", "email_address", "business_email"]),
    companyName: pick(row, ["company", "company_name", "organisation", "organization"]),
    website: pick(row, ["website", "url", "domain", "company_website"]),
    countryCode: countryToCode(pick(row, ["country", "country_code"])),
    role: pick(row, ["role", "title", "job_title", "position"]),
    department: pick(row, ["department", "dept"]),
    phone: pick(row, ["phone", "phone_number", "mobile"]),
    profileUrl: pick(row, ["profile_url", "linkedin", "profile"]),
  }));
}

function parseRows(content: string): ParsedRow[] {
  const parsed = Papa.parse<Record<string, string>>(content, {
    header: true, skipEmptyLines: true, transformHeader: (h) => h.trim(),
  });
  return recordsToRows(parsed.data);
}

/** First worksheet only - this feature is a flat contact list, not a
 *  multi-sheet workbook. A blank cell becomes "" like a CSV's empty field. */
async function parseXlsxRows(buffer: Buffer): Promise<ParsedRow[]> {
  const workbook = new ExcelJS.Workbook();
  await workbook.xlsx.load(buffer as unknown as ArrayBuffer);
  const sheet = workbook.worksheets[0];
  if (!sheet) return [];
  const headerRow = sheet.getRow(1);
  const headers: string[] = [];
  headerRow.eachCell({ includeEmpty: true }, (cell, colNumber) => {
    headers[colNumber - 1] = String(cell.value ?? "").trim();
  });
  const records: Record<string, string>[] = [];
  for (let r = 2; r <= sheet.rowCount; r++) {
    const row = sheet.getRow(r);
    if (row.cellCount === 0) continue;
    const record: Record<string, string> = {};
    let hasAnyValue = false;
    row.eachCell({ includeEmpty: true }, (cell, colNumber) => {
      const header = headers[colNumber - 1];
      if (!header) return;
      const value = cell.value;
      const text = value == null ? "" : typeof value === "object" && "text" in (value as object)
        ? String((value as { text: unknown }).text ?? "")
        : String(value);
      if (text.trim()) hasAnyValue = true;
      record[header] = text;
    });
    if (hasAnyValue) records.push(record);
  }
  return recordsToRows(records);
}

/**
 * Resolves (or creates) the company for a row using the same dedupe
 * precedence as the discovery pipeline: canonical domain first, then
 * normalized name + country. Cached per call so repeated rows for the
 * same company (the common case - several contacts at one buyer) only
 * resolve once.
 */
async function resolveCompany(
  repo: Repository, brandId: string, companyName: string, website: string | null, countryCode: string | null,
  cache: Map<string, string>,
): Promise<{ companyId: string } | { error: string }> {
  const displayName = companyName.trim().slice(0, 200);
  const canonicalName = normalizeCompanyName(displayName);
  if (!canonicalName) return { error: "company name reduced to nothing after normalization" };
  const domain = normalizeDomain(website);
  const country = countryCode && isValidCountryCode(countryCode.toUpperCase()) ? countryCode.toUpperCase() : null;
  const identity = identityKey(domain, displayName, country);

  const cached = cache.get(identity);
  if (cached) return { companyId: cached };

  let company = domain ? await repo.findCompanyByDomain(domain) : null;
  if (!company && !domain) company = await repo.findCompanyByNameCountry(canonicalName, country);

  if (!company) {
    company = await repo.insertCompany({
      canonicalName, displayName, normalizedDomain: domain, website: normalizeWebsite(website),
      countryCode: country, industry: null, description: null, buyerType: null,
      buyingSignal: domain && isGenericPlatformDomain(domain) ? "imported via generic platform URL - unverified" : null,
    });
  }
  const bc = await repo.getBrandCompany(brandId, company.id);
  if (!bc) {
    await repo.upsertBrandCompany({
      brandId, companyId: company.id, status: "approved", fitScore: null, confidence: null,
      scoreExplanation: null, flags: ["imported_contact_list"], notes: null,
    });
  }
  cache.set(identity, company.id);
  return { companyId: company.id };
}

async function importRows(
  repo: Repository, brandId: string, parsedRows: ParsedRow[], fileName: string, provider: "csv" | "xlsx",
): Promise<ContactImportResult> {
  const source = await repo.insertSource({
    provider, sourceUrl: `${provider}-import://${fileName}`, title: fileName,
    sourceType: `${provider}_import`, usageRights: "internal research file", jobId: null,
  });

  // One existing-contacts query up front, not one per row: builds the
  // dedupe set for both already-stored contacts and duplicates within
  // this same file.
  const existingEmails = new Set<string>();
  const { items: existing } = await repo.listContacts(brandId, { limit: 50000 });
  for (const c of existing) if (c.email) existingEmails.add(c.email.toLowerCase());

  const companyCache = new Map<string, string>();
  const rows: ContactImportRowResult[] = [];

  for (const r of parsedRows) {
    const base = { row: r.row, fullName: r.fullName, email: r.email, companyName: r.companyName };
    if (!r.fullName) {
      rows.push({ ...base, outcome: "error", reason: "missing full name" });
      continue;
    }
    if (!r.companyName) {
      rows.push({ ...base, outcome: "error", reason: "missing company name" });
      continue;
    }
    if (r.email && !EMAIL_RE.test(r.email)) {
      rows.push({ ...base, outcome: "error", reason: `"${r.email}" is not a valid email address` });
      continue;
    }
    if (r.email && existingEmails.has(r.email.toLowerCase())) {
      rows.push({ ...base, outcome: "duplicate_skipped", reason: "a contact with this email already exists in this brand" });
      continue;
    }

    const resolved = await resolveCompany(repo, brandId, r.companyName, r.website, r.countryCode, companyCache);
    if ("error" in resolved) {
      rows.push({ ...base, outcome: "error", reason: resolved.error });
      continue;
    }

    await repo.createContact({
      brandId, companyId: resolved.companyId, fullName: normalizePersonName(r.fullName),
      role: r.role, department: r.department, profileUrl: r.profileUrl,
      email: r.email, emailStatus: r.email ? "found" : "unknown", emailSourceId: r.email ? source.id : null,
      verificationProvider: null, verifiedAt: null, influence: null, confidence: "medium",
      sourceId: source.id, reviewStatus: "pending", phone: r.phone, discoveredBy: `${provider}_import`,
    });
    if (r.email) existingEmails.add(r.email.toLowerCase()); // guards against dupes within the same file
    rows.push({ ...base, outcome: "created", reason: null });
  }

  return {
    total: rows.length,
    created: rows.filter((r) => r.outcome === "created").length,
    duplicateSkipped: rows.filter((r) => r.outcome === "duplicate_skipped").length,
    errors: rows.filter((r) => r.outcome === "error").length,
    rows,
  };
}

export async function importContactsFromCsv(
  repo: Repository, brandId: string, csvText: string, fileName: string,
): Promise<ContactImportResult> {
  return importRows(repo, brandId, parseRows(csvText), fileName, "csv");
}

export async function importContactsFromXlsx(
  repo: Repository, brandId: string, buffer: Buffer, fileName: string,
): Promise<ContactImportResult> {
  return importRows(repo, brandId, await parseXlsxRows(buffer), fileName, "xlsx");
}
