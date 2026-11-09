import { politeFetchHtml, type FetchHtmlResult } from "@/server/fetch/polite-fetch";
import { isPlausibleEmail, nameFromEmailLocalPart, type ContactCandidate, type ContactDiscoveryContext, type ContactProvider } from "../types";

/**
 * FREE provider (PERMA foundation): reads the company's own public website —
 * homepage plus team/about/contact pages discovered from its navigation —
 * and extracts published emails (mailto: and bare), tel: phone numbers and
 * conservative person-name signals. robots.txt is honored via politeFetchHtml.
 *
 * Honest limits: JavaScript-rendered pages yield little; names are only
 * attached when the page itself presents them (link text / adjacent text);
 * otherwise a name is derived from the email local part at low confidence.
 */

const TEAM_PATH_HINT = /(team|about|contact|staff|people|leadership|company|management)/i;
const MAX_PAGES = 4;

interface FoundEmail {
  email: string;
  pageUrl: string;
  anchorText: string | null;
  excerpt: string;
}

function decodeEntities(s: string): string {
  return s
    .replace(/&#64;|&#x40;/gi, "@")
    .replace(/&#46;|&#x2e;/gi, ".")
    .replace(/&amp;/g, "&")
    .replace(/&#\d+;/g, "");
}

function extractEmails(html: string, pageUrl: string): FoundEmail[] {
  const out: FoundEmail[] = [];
  const seen = new Set<string>();
  const clean = decodeEntities(html);

  // 1. mailto: links — anchor text may carry the person's name.
  const mailtoRe = /<a\b[^>]*href=["']mailto:([^"'?]+)[^"']*["'][^>]*>([\s\S]*?)<\/a>/gi;
  for (let m; (m = mailtoRe.exec(clean)); ) {
    const email = m[1]!.trim().toLowerCase();
    if (!isPlausibleEmail(email) || seen.has(email)) continue;
    seen.add(email);
    const anchorText = m[2]!.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim() || null;
    out.push({ email, pageUrl, anchorText, excerpt: `mailto link on ${pageUrl}` });
  }

  // 2. Bare emails in the visible text (de-tagged, entity-decoded).
  const text = clean
    .replace(/<script[\s\S]*?<\/script>/gi, " ")
    .replace(/<style[\s\S]*?<\/style>/gi, " ")
    .replace(/<[^>]+>/g, " ");
  const bareRe = /\b([a-z0-9._%+-]{1,64}@[a-z0-9.-]{1,255}\.[a-z]{2,})\b/gi;
  for (let m; (m = bareRe.exec(text)); ) {
    const email = m[1]!.toLowerCase();
    if (!isPlausibleEmail(email) || seen.has(email)) continue;
    seen.add(email);
    const start = Math.max(0, m.index - 120);
    const excerpt = text.slice(start, m.index + m[1]!.length + 120).replace(/\s+/g, " ").trim();
    out.push({ email, pageUrl, anchorText: null, excerpt });
  }
  return out;
}

function extractPhones(html: string): string[] {
  const out = new Set<string>();
  const telRe = /href=["']tel:([^"']+)["']/gi;
  for (let m; (m = telRe.exec(html)); ) {
    const num = m[1]!.replace(/[^\d+() -]/g, "").trim();
    if (num.replace(/\D/g, "").length >= 7) out.add(num);
  }
  return [...out].slice(0, 3);
}

function extractTeamLinks(html: string, origin: string): string[] {
  const links = new Set<string>();
  const hrefRe = /href=["']([^"'#]+)["']/gi;
  for (let m; (m = hrefRe.exec(html)); ) {
    try {
      const u = new URL(m[1]!, origin);
      if (u.origin !== origin) continue;
      if (TEAM_PATH_HINT.test(u.pathname)) links.add(u.toString());
    } catch { /* skip */ }
  }
  return [...links].slice(0, MAX_PAGES - 1);
}

/** Person-name heuristic for anchor text: 2–4 capitalized words, no email. */
function looksLikePersonName(text: string | null): string | null {
  if (!text) return null;
  if (text.includes("@")) return null;
  const words = text.trim().split(/\s+/);
  if (words.length < 2 || words.length > 4) return null;
  if (!words.every((w) => /^[A-ZÁ-Ü][a-zá-ü'.-]{1,29}$/.test(w))) return null;
  return words.join(" ");
}

const GENERIC_LOCALS = /^(info|contact|sales|hello|enquiries?|support|office|admin|administrator|marketing|orders?|export|imports?|mail|hq|service)$/i;

export class TeamPageProvider implements ContactProvider {
  readonly name = "team_page";
  readonly label = "Company website team/contact pages (free)";
  readonly costTier = "free" as const;

  isConfigured(): boolean { return true; } // free foundation: always available
  setupHint(): string | null { return null; }

  async discoverContacts(ctx: ContactDiscoveryContext): Promise<ContactCandidate[]> {
    const fetchHtml = ctx.fetchHtml ?? politeFetchHtml;
    const website = ctx.company.website ?? (ctx.company.normalizedDomain ? `https://${ctx.company.normalizedDomain}` : null);
    if (!website) return [];
    let origin: string;
    try { origin = new URL(website).origin; } catch { return []; }

    const pages: FetchHtmlResult[] = [];
    const home = await fetchHtml(origin + "/");
    if (!home.ok || !home.html) return [];
    pages.push(home);
    for (const link of extractTeamLinks(home.html, origin)) {
      if (pages.length >= MAX_PAGES) break;
      const p = await fetchHtml(link);
      if (p.ok && p.html) pages.push(p);
    }

    const candidates: ContactCandidate[] = [];
    const seenEmails = new Set<string>();
    const phones = [...new Set(pages.flatMap((p) => extractPhones(p.html!)))];

    for (const page of pages) {
      for (const found of extractEmails(page.html!, page.finalUrl)) {
        if (candidates.length >= ctx.limit) break;
        if (seenEmails.has(found.email)) continue;
        seenEmails.add(found.email);
        const local = found.email.split("@")[0]!;
        const onDomain = ctx.company.normalizedDomain
          ? found.email.endsWith("@" + ctx.company.normalizedDomain)
          : false;
        const generic = GENERIC_LOCALS.test(local);
        const anchorName = looksLikePersonName(found.anchorText);
        const derivedName = anchorName ?? (generic ? null : nameFromEmailLocalPart(local));
        const fallback = generic
          ? `${local[0]!.toUpperCase()}${local.slice(1)} (role address)`
          : local[0]!.toUpperCase() + local.slice(1);
        candidates.push({
          fullName: derivedName ?? fallback,
          role: null,
          department: null,
          profileUrl: null,
          email: found.email,
          emailKind: "discovered",
          phone: phones[0] ?? null,
          confidence: anchorName ? "medium" : onDomain ? (generic ? "low" : "medium") : "low",
          evidenceUrl: found.pageUrl,
          evidenceTitle: null,
          excerpt: found.excerpt.slice(0, 300),
        });
      }
    }
    return candidates;
  }
}
