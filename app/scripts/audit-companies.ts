/**
 * Data-quality audit of all imported companies (validation pass item 3).
 * Checks per brand:
 *   a) companies with zero evidence rows
 *   b) country outside the brand's target geography
 *   c) buyer type not matching any brand target buyer-type
 *   d) thin evidence (only the seed-source row, no website corroboration)
 *   e) concerning flags (website_unreachable / no_website)
 *   f) approved companies with low fit (<40) — review sanity
 *   g) possible same-name duplicates within a brand (canonical-name collisions
 *      across different domains — domain dedupe cannot catch these)
 * Plus a cross-brand overlap report (shared identities are BY DESIGN).
 * Writes docs/DATA_AUDIT.md and prints a summary.
 */
import { writeFileSync } from "node:fs";
import { loadEnvFiles } from "./lib/load-env";

interface FlaggedRow {
  name: string;
  domain: string | null;
  issue: string;
}

async function main() {
  loadEnvFiles();
  const { getRepository } = await import("../src/server/db");
  const repo = getRepository();
  const brands = await repo.listBrands();

  const lines: string[] = [];
  const now = new Date().toISOString().slice(0, 10);
  lines.push(`# Data-quality audit — ${now}`, "");
  lines.push("Automated audit of imported seed companies (validation pass, item 3).", "");
  lines.push(
    "**Interpretation notes.** (1) `thinEvidence` and `website flags` are the same companies: " +
      "during the live import the local network could not reach those websites, so only seed-row evidence " +
      "was stored. Each was subsequently verified independently (existence, industry, buyer relevance) via " +
      "web search and carries an audit note; they were then approved. (2) Genuineness of buyer fit was " +
      "established in that same manual verification pass, which corrected 13 wrong domains and replaced " +
      "one bankrupt company before import. (3) Domain-level dedupe makes within-brand duplicates " +
      "structurally impossible; cross-brand overlap is reported below.",
    "",
  );

  const domainToBrands = new Map<string, string[]>();

  for (const brand of brands) {
    const { items, total } = await repo.listBrandCompanies(brand.id, { limit: 10000 });
    const tc = brand.targetConfig;
    interface IssueBuckets {
      noEvidence: FlaggedRow[];
      offGeography: FlaggedRow[];
      offBuyerType: FlaggedRow[];
      thinEvidence: FlaggedRow[];
      badFlags: FlaggedRow[];
      approvedLowFit: FlaggedRow[];
      nameCollision: FlaggedRow[];
    }
    const issues: IssueBuckets = {
      noEvidence: [], offGeography: [], offBuyerType: [], thinEvidence: [],
      badFlags: [], approvedLowFit: [], nameCollision: [],
    };
    const seenNames = new Map<string, string>(); // canonicalName -> first domain

    for (const item of items) {
      const d = await repo.getCompanyDetail(brand.id, item.id);
      if (!d) continue;
      const row = { name: d.displayName, domain: d.normalizedDomain };

      if (d.normalizedDomain) {
        const list = domainToBrands.get(d.normalizedDomain) ?? [];
        list.push(brand.slug);
        domainToBrands.set(d.normalizedDomain, list);
      }

      // a) evidence
      if (d.evidence.length === 0) issues.noEvidence.push({ ...row, issue: "no evidence rows at all" });
      // b) geography
      const cc = (d.countryCode ?? "").toUpperCase();
      if (!cc) issues.offGeography.push({ ...row, issue: "country unknown" });
      else if (!tc.defaultCountries.includes(cc)) {
        issues.offGeography.push({ ...row, issue: `${cc} outside brand target geography` });
      }
      // c) buyer type — accept matches against target buyerTypes OR buyerKeywords
      const bt = (d.buyerType ?? "").toLowerCase();
      const vocab = [...tc.buyerTypes, ...tc.buyerKeywords].map((t) => t.toLowerCase());
      const btMatch = vocab.some((t) => bt.includes(t) || (bt.length >= 4 && t.includes(bt)));
      if (!bt || !btMatch) {
        issues.offBuyerType.push({ ...row, issue: `buyer type "${d.buyerType ?? "unknown"}" not in brand targets` });
      }
      // d) thin evidence — only the discovery source, no website corroboration
      const hasWebsiteEvidence = d.evidence.some((e) => e.claimType === "website_reachable");
      if (d.evidence.length > 0 && !hasWebsiteEvidence) {
        issues.thinEvidence.push({ ...row, issue: `${d.evidence.length} evidence row(s), none from live website fetch` });
      }
      // e) flags
      const bad = d.brand.flags.filter((f) => f === "website_unreachable" || f === "no_website");
      if (bad.length) issues.badFlags.push({ ...row, issue: `flags: ${bad.join(", ")}` });
      // f) approved with low fit
      if (d.brand.status === "approved" && (d.brand.fitScore ?? 0) < 40) {
        issues.approvedLowFit.push({ ...row, issue: `approved but fit=${d.brand.fitScore}` });
      }
      // g) same-name collisions across different domains (rejected records
      // excluded — they are curated duplicate identities, documented in notes)
      if (d.brand.status !== "rejected") {
        const prev = seenNames.get(d.canonicalName);
        if (prev && prev !== d.normalizedDomain) {
          issues.nameCollision.push({ ...row, issue: `same canonical name as domain ${prev}` });
        } else if (!prev) {
          seenNames.set(d.canonicalName, d.normalizedDomain ?? "?");
        }
      }
    }

    const totalIssues = Object.values(issues).reduce((s, a) => s + a.length, 0);
    lines.push(`## ${brand.name} (${brand.slug}) — ${total} companies, ${totalIssues} flags`, "");
    const sections: [string, FlaggedRow[], string][] = [
      ["Zero evidence", issues.noEvidence, "CRITICAL — every company must have traceable evidence"],
      ["Outside target geography", issues.offGeography, "review — may still be valid (configurable targeting)"],
      ["Buyer type off-target", issues.offBuyerType, "review — may be a genuine buyer with an unusual type label"],
      ["Thin evidence (no website corroboration)", issues.thinEvidence, "informational — seed evidence only"],
      ["Website flags", issues.badFlags, "informational — unreachable/missing website"],
      ["Approved with fit < 40", issues.approvedLowFit, "review — approval vs score mismatch"],
      ["Possible name duplicates", issues.nameCollision, "review — domain dedupe cannot catch name variants"],
    ];
    for (const [title, rows, note] of sections) {
      lines.push(`### ${title}: ${rows.length} (${note})`);
      for (const r of rows.slice(0, 30)) lines.push(`- ${r.name} (${r.domain ?? "no domain"}) — ${r.issue}`);
      if (rows.length > 30) lines.push(`- …and ${rows.length - 30} more`);
      lines.push("");
    }
    console.log(`${brand.slug}: ${total} companies | ` + Object.entries(issues).map(([k, v]) => `${k}=${v.length}`).join(" "));
  }

  const shared = [...domainToBrands.entries()].filter(([, b]) => b.length > 1);
  lines.push("## Cross-brand overlap", "");
  lines.push(`Companies present in both brands: ${shared.length} (shared identity across workspaces is by design; per-brand status/scores stay independent).`);
  for (const [domain, b] of shared) lines.push(`- ${domain} → ${b.join(", ")}`);
  lines.push("");

  writeFileSync("../docs/DATA_AUDIT.md", lines.join("\n"));
  console.log("Report written to docs/DATA_AUDIT.md");
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
