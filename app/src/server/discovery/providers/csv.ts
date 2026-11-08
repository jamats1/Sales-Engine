import Papa from "papaparse";
import type { RawCandidate, SearchContext, SearchProvider } from "../types";
import { isValidCountryCode } from "@/lib/countries";

/**
 * CSV import provider — the always-available fallback source (PRD §7.1).
 * Accepts a CSV with a header row. Flexible column names; unknown columns
 * are ignored. Rows missing a name are skipped with a parse note.
 *
 * Recognised headers (case-insensitive):
 *   name | company | company_name
 *   website | url | domain
 *   country | country_code        (ISO alpha-2 or common names)
 *   industry | sector
 *   description | about
 *   buyer_type | type
 *   buying_signal | signal
 *   evidence_url | source_url | source
 *   evidence_title | source_title
 */

const COUNTRY_NAME_TO_CODE: Record<string, string> = {
  "south africa": "ZA", nigeria: "NG", kenya: "KE", ghana: "GH", tanzania: "TZ",
  egypt: "EG", morocco: "MA", algeria: "DZ", ethiopia: "ET", uganda: "UG",
  zambia: "ZM", zimbabwe: "ZW", rwanda: "RW", senegal: "SN", "côte d'ivoire": "CI",
  "ivory coast": "CI", mauritius: "MU", botswana: "BW", namibia: "NA", mozambique: "MZ",
  angola: "AO", cameroon: "CM", "united kingdom": "GB", uk: "GB", "great britain": "GB",
  ireland: "IE", germany: "DE", france: "FR", netherlands: "NL", holland: "NL",
  belgium: "BE", spain: "ES", portugal: "PT", italy: "IT", austria: "AT",
  sweden: "SE", norway: "NO", denmark: "DK", finland: "FI", poland: "PL",
  czechia: "CZ", "czech republic": "CZ", hungary: "HU", romania: "RO", greece: "GR",
  switzerland: "CH", "united states": "US", usa: "US", canada: "CA",
  "united arab emirates": "AE", uae: "AE", "saudi arabia": "SA", china: "CN",
  india: "IN", australia: "AU", "new zealand": "NZ", turkey: "TR", "türkiye": "TR",
};

export function countryToCode(raw: string | null | undefined): string | null {
  if (!raw) return null;
  const s = raw.trim();
  if (!s) return null;
  const up = s.toUpperCase();
  if (isValidCountryCode(up)) return up;
  return COUNTRY_NAME_TO_CODE[s.toLowerCase()] ?? null;
}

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

export interface CsvParseResult {
  candidates: RawCandidate[];
  skipped: { row: number; reason: string }[];
}

export function parseCompanyCsv(content: string, defaultSourceName: string): CsvParseResult {
  const parsed = Papa.parse<Record<string, string>>(content, {
    header: true,
    skipEmptyLines: true,
    transformHeader: (h) => h.trim(),
  });
  const candidates: RawCandidate[] = [];
  const skipped: CsvParseResult["skipped"] = [];
  parsed.data.forEach((row, i) => {
    const name = pick(row, ["name", "company", "company_name"]);
    if (!name) {
      skipped.push({ row: i + 2, reason: "missing company name" });
      return;
    }
    candidates.push({
      name,
      website: pick(row, ["website", "url", "domain"]),
      countryCode: countryToCode(pick(row, ["country", "country_code"])),
      industry: pick(row, ["industry", "sector"]),
      description: pick(row, ["description", "about"]),
      buyerType: pick(row, ["buyer_type", "type"]),
      buyingSignal: pick(row, ["buying_signal", "signal"]),
      sourceUrl: pick(row, ["evidence_url", "source_url", "source"]),
      sourceTitle: pick(row, ["evidence_title", "source_title"]) ?? defaultSourceName,
    });
  });
  return { candidates, skipped };
}

export class CsvProvider implements SearchProvider {
  readonly name = "csv";
  readonly label = "CSV import (manual research file)";

  isConfigured(): boolean {
    return true;
  }
  setupHint(): string | null {
    return null;
  }

  async search(ctx: SearchContext): Promise<RawCandidate[]> {
    const content = ctx.filters.csvContent;
    if (!content || !content.trim()) {
      throw new Error("CSV provider selected but no CSV content was supplied with the job.");
    }
    const { candidates, skipped } = parseCompanyCsv(content, ctx.filters.csvFileName ?? "uploaded CSV");
    if (skipped.length > 0) {
      // Surface skips in the job error field without failing the run.
      console.warn(`[csv-provider] skipped ${skipped.length} row(s): ${skipped.map((s) => `row ${s.row} (${s.reason})`).join("; ")}`);
    }
    return candidates.slice(0, ctx.limit);
  }
}
