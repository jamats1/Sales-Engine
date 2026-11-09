import { getEnv } from "@/env";

/**
 * Polite fetch utilities for evidence collection (PRD §10):
 * honors robots.txt, uses an honest User-Agent, enforces timeouts and
 * per-host concurrency limits, never bypasses logins/CAPTCHAs/paywalls.
 */

const robotsCache = new Map<string, { allows: boolean; fetchedAt: number }>();
const ROBOTS_TTL_MS = 60 * 60 * 1000;
const hostLastFetch = new Map<string, number>();
const MIN_HOST_INTERVAL_MS = 1500;

export interface FetchResult {
  ok: boolean;
  status: number | null;
  finalUrl: string;
  title: string | null;
  metaDescription: string | null;
  textSnippet: string | null;
  blockedByRobots: boolean;
  error: string | null;
  fetchedAt: string;
}

/** Very small robots.txt checker: respects `Disallow: /` for * or our UA. */
export async function robotsAllow(url: string): Promise<boolean> {
  let origin: string;
  try {
    origin = new URL(url).origin;
  } catch {
    return false;
  }
  const cached = robotsCache.get(origin);
  if (cached && Date.now() - cached.fetchedAt < ROBOTS_TTL_MS) return cached.allows;
  let allows = true;
  try {
    const res = await fetch(`${origin}/robots.txt`, {
      headers: { "user-agent": getEnv().DISCOVERY_USER_AGENT },
      signal: AbortSignal.timeout(8000),
      redirect: "follow",
    });
    if (res.ok) {
      const body = (await res.text()).toLowerCase();
      // Conservative: if any group fully disallows root for *, stay out.
      const groups = body.split(/user-agent:\s*/).slice(1);
      for (const g of groups) {
        const nl = g.indexOf("\n");
        const ua = nl === -1 ? g : g.slice(0, nl);
        const rest = nl === -1 ? "" : g.slice(nl);
        if ((ua.trim() === "*" || ua.includes("soleyhuandasalesengine")) && /disallow:\s*\/\s*(\r?$|\n)/m.test(rest)) {
          allows = false;
          break;
        }
      }
    }
  } catch {
    // robots.txt unreachable → default allow (standard crawler behavior).
    allows = true;
  }
  robotsCache.set(origin, { allows, fetchedAt: Date.now() });
  return allows;
}

async function throttleHost(url: string): Promise<void> {
  let host = "";
  try { host = new URL(url).host; } catch { return; }
  const last = hostLastFetch.get(host) ?? 0;
  const wait = MIN_HOST_INTERVAL_MS - (Date.now() - last);
  if (wait > 0) await new Promise((r) => setTimeout(r, wait));
  hostLastFetch.set(host, Date.now());
}

export interface FetchHtmlResult {
  ok: boolean;
  status: number | null;
  finalUrl: string;
  html: string | null;
  blockedByRobots: boolean;
  error: string | null;
  fetchedAt: string;
}

/**
 * Fetch raw HTML for contact extraction (Phase D). Same politeness rules as
 * politeFetch: robots.txt, honest UA, timeouts, per-host throttling.
 */
export async function politeFetchHtml(url: string): Promise<FetchHtmlResult> {
  const env = getEnv();
  const base: FetchHtmlResult = {
    ok: false, status: null, finalUrl: url, html: null,
    blockedByRobots: false, error: null, fetchedAt: new Date().toISOString(),
  };
  if (!(await robotsAllow(url))) {
    return { ...base, blockedByRobots: true, error: "Blocked by robots.txt" };
  }
  await throttleHost(url);
  try {
    const res = await fetch(url, {
      headers: {
        "user-agent": env.DISCOVERY_USER_AGENT,
        accept: "text/html,application/xhtml+xml",
      },
      signal: AbortSignal.timeout(env.JOB_FETCH_TIMEOUT_MS),
      redirect: "follow",
    });
    base.status = res.status;
    base.finalUrl = res.url;
    if (!res.ok) {
      base.error = `HTTP ${res.status}`;
      return base;
    }
    const ctype = res.headers.get("content-type") ?? "";
    if (!ctype.includes("text/html") && !ctype.includes("application/xhtml")) {
      base.error = `Non-HTML content (${ctype.split(";")[0]})`;
      return base;
    }
    base.html = (await res.text()).slice(0, 500_000);
    base.ok = true;
    return base;
  } catch (err) {
    base.error = err instanceof Error ? err.message.slice(0, 200) : "fetch failed";
    return base;
  }
}

/** Fetch a public page and extract title/meta/text snippet for evidence. */
export async function politeFetch(url: string): Promise<FetchResult> {
  const env = getEnv();
  const base: FetchResult = {
    ok: false, status: null, finalUrl: url, title: null, metaDescription: null,
    textSnippet: null, blockedByRobots: false, error: null, fetchedAt: new Date().toISOString(),
  };
  if (!(await robotsAllow(url))) {
    return { ...base, blockedByRobots: true, error: "Blocked by robots.txt" };
  }
  await throttleHost(url);
  try {
    const res = await fetch(url, {
      headers: {
        "user-agent": env.DISCOVERY_USER_AGENT,
        accept: "text/html,application/xhtml+xml",
      },
      signal: AbortSignal.timeout(env.JOB_FETCH_TIMEOUT_MS),
      redirect: "follow",
    });
    base.status = res.status;
    base.finalUrl = res.url;
    if (!res.ok) {
      base.error = `HTTP ${res.status}`;
      return base;
    }
    const ctype = res.headers.get("content-type") ?? "";
    if (!ctype.includes("text/html") && !ctype.includes("application/xhtml")) {
      base.error = `Non-HTML content (${ctype.split(";")[0]})`;
      return base;
    }
    const html = await res.text();
    const titleMatch = html.match(/<title[^>]*>([^<]{0,300})<\/title>/i);
    base.title = titleMatch?.[1]?.trim().replace(/\s+/g, " ") ?? null;
    const metaMatch =
      html.match(/<meta[^>]+name=["']description["'][^>]+content=["']([^"']{0,500})["']/i) ??
      html.match(/<meta[^>]+content=["']([^"']{0,500})["'][^>]+name=["']description["']/i);
    base.metaDescription = metaMatch?.[1]?.trim() ?? null;
    const text = html
      .replace(/<script[\s\S]*?<\/script>/gi, " ")
      .replace(/<style[\s\S]*?<\/style>/gi, " ")
      .replace(/<[^>]+>/g, " ")
      .replace(/\s+/g, " ")
      .trim();
    base.textSnippet = text.slice(0, 4000) || null;
    base.ok = true;
    return base;
  } catch (err) {
    base.error = err instanceof Error ? err.message.slice(0, 200) : "fetch failed";
    return base;
  }
}
