/**
 * Shared, client-safe navigation + global-search model.
 *
 * One source of truth for the 8-hub sidebar (AppShell) and the command palette:
 * hub/page labels, routes, admin-only flags and collapsed-sidebar targets all
 * come from `HUBS`. The palette's static page index is derived from the same
 * config, so nav and search cannot drift when routes change.
 *
 * This module is intentionally free of server imports and React hooks; only
 * lucide icon components are referenced for presentation.
 */

import {
  BarChart3,
  Briefcase,
  Building2,
  LayoutDashboard,
  Mail,
  Radar,
  Radio,
  Settings,
} from "lucide-react";

export interface NavChild {
  href?: string;
  label: string;
  soon?: boolean;
  adminOnly?: boolean;
  /** Extra search terms (synonyms / legacy labels) for the command palette. */
  keywords?: string[];
}

export interface NavHub {
  id: string;
  label: string;
  icon: typeof Settings;
  /**
   * Direct destination for direct hubs, and the representative route used by
   * the collapsed sidebar (and tooltip link) for parent hubs.
   */
  href: string;
  /** Short description shown in the command palette's hub results. */
  description: string;
  keywords?: string[];
  children?: NavChild[];
}

/**
 * Eight workflow-oriented top-level hubs. Every one of the 24 pre-existing
 * routes stays reachable as a child (or direct hub); `Channels` remains a
 * disabled placeholder and is deliberately not part of the searchable pages.
 */
export const HUBS: NavHub[] = [
  {
    id: "overview",
    label: "Overview",
    icon: LayoutDashboard,
    href: "/dashboard",
    description: "Commercial overview, daily activity and recent opportunities",
    keywords: ["dashboard", "home", "overview", "commercial", "pulse"],
  },
  {
    id: "prospects",
    label: "Prospects",
    icon: Building2,
    href: "/companies",
    description: "Companies, contacts, discovery and review",
    keywords: ["prospects", "companies", "buyers", "contacts", "discovery", "targeting", "review"],
    children: [
      { href: "/companies", label: "Companies", keywords: ["companies", "buyers", "prospects", "accounts"] },
      { href: "/contacts", label: "Contacts", keywords: ["contacts", "people", "leads"] },
      { href: "/discovery", label: "Discovery", keywords: ["discovery", "jobs", "search"] },
      { href: "/segments", label: "Targeting", keywords: ["targeting", "segments", "icp"] },
      { href: "/review", label: "Review Queue", keywords: ["review", "queue", "approvals"] },
    ],
  },
  {
    id: "campaigns",
    label: "Campaigns",
    icon: Radio,
    href: "/campaigns",
    description: "Email campaigns and sending schedule",
    keywords: ["campaigns", "email", "outreach"],
    children: [
      { href: "/campaigns", label: "Campaigns", keywords: ["campaigns", "email"] },
      { href: "/schedule", label: "Sending Schedule", keywords: ["schedule", "sending", "windows"] },
    ],
  },
  {
    id: "inbox",
    label: "Inbox",
    icon: Mail,
    href: "/inbox",
    description: "Buyer replies, inbox threads and sent mail",
    keywords: ["inbox", "replies", "threads", "mail", "sent"],
    children: [
      { href: "/inbox", label: "Inbox", keywords: ["inbox", "replies", "threads"] },
      { href: "/sent", label: "Sent", keywords: ["sent", "outbox", "mail"] },
    ],
  },
  {
    id: "crm",
    label: "CRM",
    icon: Briefcase,
    href: "/pipeline",
    description: "Opportunities, quotations and supplier matching",
    keywords: ["crm", "pipeline", "opportunities", "deals", "quotations", "supplier matching"],
    children: [
      { href: "/pipeline", label: "Pipeline", keywords: ["pipeline", "opportunities", "deals"] },
      { href: "/matching", label: "Supplier Matching", keywords: ["supplier matching", "matching", "suppliers"] },
    ],
  },
  {
    id: "intelligence",
    label: "Intelligence",
    icon: Radar,
    href: "/procurement",
    description: "Procurement, awards, signals and sources",
    keywords: ["intelligence", "procurement", "tenders", "awards", "signals", "sources", "evidence"],
    children: [
      { href: "/procurement", label: "Procurement", keywords: ["procurement", "tenders"] },
      { href: "/awards", label: "Awards", keywords: ["awards", "contracts", "tenders"] },
      { href: "/signals", label: "Signals", keywords: ["signals", "intent"] },
      { href: "/sources", label: "Sources", keywords: ["sources", "evidence"] },
    ],
  },
  {
    id: "reports",
    label: "Reports",
    icon: BarChart3,
    href: "/analytics",
    description: "Email, revenue and AI usage reporting",
    keywords: ["reports", "analytics", "revenue", "ai usage"],
  },
  {
    id: "settings",
    label: "Settings",
    icon: Settings,
    href: "/settings",
    description: "Workspace, team, mailboxes and integrations",
    keywords: ["settings", "workspace", "team", "mailboxes", "integrations"],
    children: [
      {
        href: "/settings/businesses",
        label: "Business Management",
        adminOnly: true,
        keywords: ["business management", "project scope", "businesses", "brands", "workspace"],
      },
      { href: "/settings/users", label: "Team & Access", keywords: ["team", "users", "access", "members", "roles"] },
      { href: "/settings/catalogs", label: "Catalog Links", keywords: ["catalogs", "catalog links", "products"] },
      { href: "/mailboxes", label: "Mailboxes & Domains", keywords: ["mailboxes", "domains", "email", "sending"] },
      { href: "/settings/providers", label: "Integrations", keywords: ["integrations", "providers", "api", "ai"] },
      { href: "/suppression", label: "Suppression List", keywords: ["suppression", "blocklist", "do not contact"] },
      { label: "Channels", soon: true },
      { href: "/settings", label: "Settings", keywords: ["settings", "preferences", "profile", "workspace"] },
    ],
  },
];

const TITLES: [RegExp, string][] = [
  [/^\/dashboard$/, "Overview"],
  [/^\/companies$/, "Companies"],
  [/^\/companies\/.+/, "Company profile"],
  [/^\/contacts$/, "Contacts"],
  [/^\/pipeline$/, "Commercial pipeline"],
  [/^\/pipeline\/new$/, "New opportunity"],
  [/^\/pipeline\/.+/, "Opportunity workspace"],
  [/^\/review$/, "Review queue"],
  [/^\/inbox(\/.*)?$/, "Inbox"],
  [/^\/sent$/, "Sent"],
  [/^\/segments$/, "Targeting"],
  [/^\/discovery$/, "Discovery jobs"],
  [/^\/signals$/, "Signals"],
  [/^\/awards$/, "Award intelligence"],
  [/^\/matching$/, "Supplier matching"],
  [/^\/procurement$/, "Procurement intelligence"],
  [/^\/sources$/, "Sources"],
  [/^\/analytics$/, "Reports"],
  [/^\/settings\/businesses$/, "Project scope"],
  [/^\/settings\/businesses\/.+/, "Business profile"],
  [/^\/settings\/providers$/, "Integrations"],
  [/^\/settings$/, "Settings"],
];

/** Breadcrumb title for a pathname. */
export function pageTitle(pathname: string): string {
  for (const [re, title] of TITLES) if (re.test(pathname)) return title;
  return "AI Sales";
}

/** Route is the href itself or a nested path under it. */
export function pathMatches(pathname: string, href: string): boolean {
  return pathname === href || pathname.startsWith(`${href}/`);
}

export interface ActiveNav {
  hubId: string | null;
  childHref: string | null;
}

/**
 * Resolve the active hub (and active child, if any). Longest child prefix
 * wins so `/settings/businesses/[id]` maps to Business Management rather than
 * the generic `/settings` child; nested routes like `/pipeline/new` and
 * `/companies/[id]` light up their parent hub and child route.
 */
export function resolveActiveNav(pathname: string): ActiveNav {
  let best: { hubId: string; href: string } | null = null;
  for (const hub of HUBS) {
    if (!hub.children) continue;
    for (const child of hub.children) {
      if (!child.href || !pathMatches(pathname, child.href)) continue;
      if (!best || child.href.length > best.href.length) best = { hubId: hub.id, href: child.href };
    }
  }
  if (best) return { hubId: best.hubId, childHref: best.href };
  for (const hub of HUBS) {
    if (!hub.children && pathMatches(pathname, hub.href)) return { hubId: hub.id, childHref: null };
  }
  return { hubId: null, childHref: null };
}

// ── Static search entries (hubs + the 24 real pages) ──────────────────────

export interface SearchLink {
  id: string;
  title: string;
  subtitle: string;
  href: string;
}

export interface SearchHubEntry extends SearchLink {
  kind: "hub";
  hubId: string;
  hubLabel: string;
  keywords: string[];
}

export interface NavPage extends SearchLink {
  kind: "page";
  hubId: string;
  hubLabel: string;
  adminOnly?: boolean;
  keywords: string[];
}

export type StaticSearchEntry = SearchHubEntry | NavPage;

/** The 8 hubs as searchable/quick-link entries (hub label + description). */
export const SEARCH_HUBS: SearchHubEntry[] = HUBS.map((hub) => ({
  id: `hub:${hub.id}`,
  title: hub.label,
  subtitle: `Hub · ${hub.description}`,
  href: hub.href,
  kind: "hub" as const,
  hubId: hub.id,
  hubLabel: hub.label,
  keywords: [hub.id, ...(hub.keywords ?? [])].map((keyword) => keyword.toLowerCase()),
}));

/**
 * The 24 real, navigable pages, each with its hub context. Derived from HUBS:
 * direct hubs contribute their own page; parent hubs contribute their children.
 * `Channels` (soon placeholder, no href) and any other non-link children are
 * excluded — search never offers a non-actionable destination.
 */
export const NAV_PAGES: NavPage[] = (() => {
  const pages: NavPage[] = [];
  for (const hub of HUBS) {
    if (!hub.children) {
      pages.push({
        id: `page:${hub.href}`,
        title: hub.label,
        subtitle: `${hub.label} · ${hub.href}`,
        href: hub.href,
        kind: "page",
        hubId: hub.id,
        hubLabel: hub.label,
        keywords: [hub.id, ...(hub.keywords ?? [])].map((keyword) => keyword.toLowerCase()),
      });
      continue;
    }
    for (const child of hub.children) {
      if (!child.href) continue;
      pages.push({
        id: `page:${child.href}`,
        title: child.label,
        subtitle: `${hub.label} · ${child.href}`,
        href: child.href,
        kind: "page",
        hubId: hub.id,
        hubLabel: hub.label,
        adminOnly: child.adminOnly,
        keywords: [hub.id, ...(hub.keywords ?? []), ...(child.keywords ?? [])].map((keyword) =>
          keyword.toLowerCase(),
        ),
      });
    }
  }
  return pages;
})();

/** Empty-query quick links: all 8 hubs (hub icon + label + representative route). */
export const QUICK_LINKS: SearchHubEntry[] = SEARCH_HUBS;

function scoreStaticEntry(entry: StaticSearchEntry, query: string): number {
  const title = entry.title.toLowerCase();
  let score = 0;
  if (title === query) score += 100;
  else if (title.startsWith(query)) score += 80;
  else if (title.split(/\s+/).some((word) => word.startsWith(query))) score += 60;
  else if (title.includes(query)) score += 40;

  const hub = entry.hubLabel.toLowerCase();
  if (hub === query) score += 25;
  else if (hub.startsWith(query)) score += 15;
  else if (hub.includes(query)) score += 8;

  if (entry.keywords.some((keyword) => keyword === query)) score += 20;
  else if (entry.keywords.some((keyword) => keyword.startsWith(query))) score += 10;

  // Prefer the concrete page over its hub on ties.
  if (entry.kind === "page") score += 5;
  return score;
}

/**
 * Client-side page search: all 8 hubs + all 24 real routes (minus admin-only
 * pages for non-admins). Every whitespace-separated token must match the
 * entry's title, hub context, path or keywords. Results are ranked so exact /
 * prefix title matches come first; ties prefer the concrete page over its hub.
 * An empty query returns [] — the palette shows QUICK_LINKS instead.
 */
export function filterStaticPages(
  query: string,
  opts: { isAdmin?: boolean } = {},
): StaticSearchEntry[] {
  const normalized = query.trim().toLowerCase().replace(/\s+/g, " ");
  if (!normalized) return [];
  const tokens = normalized.split(" ");
  const includeAdmin = opts.isAdmin === true;
  const scored: { entry: StaticSearchEntry; score: number; order: number }[] = [];

  const candidates: StaticSearchEntry[] = [...SEARCH_HUBS, ...NAV_PAGES];
  for (let index = 0; index < candidates.length; index += 1) {
    const entry = candidates[index];
    if (!entry) continue;
    if (entry.kind === "page" && entry.adminOnly && !includeAdmin) continue;
    const haystack = [
      entry.title,
      entry.subtitle,
      entry.href,
      entry.keywords.join(" "),
    ]
      .join(" ")
      .toLowerCase();
    if (!tokens.every((token) => haystack.includes(token))) continue;
    scored.push({ entry, score: scoreStaticEntry(entry, normalized), order: index });
  }

  scored.sort((a, b) => {
    if (b.score !== a.score) return b.score - a.score;
    if (a.entry.kind !== b.entry.kind) return a.entry.kind === "page" ? -1 : 1;
    return a.order - b.order;
  });
  return scored.map((item) => item.entry);
}

// ── Workspace search API contract ─────────────────────────────────────────

export interface WorkspaceSearchItem {
  id: string;
  title: string;
  subtitle: string;
  href: string;
}

export interface WorkspaceSearchResults {
  companies: WorkspaceSearchItem[];
  contacts: WorkspaceSearchItem[];
  opportunities: WorkspaceSearchItem[];
  threads: WorkspaceSearchItem[];
}

export const EMPTY_SEARCH_RESULTS: WorkspaceSearchResults = {
  companies: [],
  contacts: [],
  opportunities: [],
  threads: [],
};

const SEARCH_RESULT_GROUPS = ["companies", "contacts", "opportunities", "threads"] as const;

/**
 * Defensively normalise `GET /api/search?q=` JSON. Returns null when the
 * envelope or any result array is malformed (so the palette can show its
 * error/retry state instead of rendering partial/stale data). Individually
 * malformed items are skipped.
 */
export function normalizeSearchResponse(payload: unknown): WorkspaceSearchResults | null {
  if (!payload || typeof payload !== "object") return null;
  const results = (payload as { results?: unknown }).results;
  if (!results || typeof results !== "object") return null;
  const record = results as Record<string, unknown>;
  const normalized = {} as WorkspaceSearchResults;

  for (const key of SEARCH_RESULT_GROUPS) {
    const raw = record[key];
    if (!Array.isArray(raw)) return null;
    const items: WorkspaceSearchItem[] = [];
    for (const candidate of raw) {
      if (!candidate || typeof candidate !== "object") continue;
      const item = candidate as Record<string, unknown>;
      if (
        typeof item.id !== "string" ||
        !item.id ||
        typeof item.title !== "string" ||
        !item.title ||
        typeof item.href !== "string" ||
        !item.href
      ) {
        continue;
      }
      items.push({
        id: item.id,
        title: item.title,
        subtitle: typeof item.subtitle === "string" ? item.subtitle : "",
        href: item.href,
      });
    }
    normalized[key] = items;
  }
  return normalized;
}

// ── Pure result/selection helpers (shared by the palette + scratch tests) ──

/** Flatten grouped results in display order for a single selection index space. */
export function flattenResultGroups<T>(groups: readonly { items: readonly T[] }[]): T[] {
  const flat: T[] = [];
  for (const group of groups) flat.push(...group.items);
  return flat;
}

/** Keep a selection index valid as the result list changes. -1 means no results. */
export function clampSelection(current: number, total: number): number {
  if (total <= 0) return -1;
  if (current < 0) return 0;
  if (current >= total) return total - 1;
  return current;
}

/**
 * Move the active selection by one step, wrapping at both ends. With no
 * current selection, ArrowDown selects the first item and ArrowUp the last.
 */
export function moveSelection(current: number, delta: number, total: number): number {
  if (total <= 0) return -1;
  if (current < 0 || current >= total) return delta >= 0 ? 0 : total - 1;
  return ((current + delta) % total + total) % total;
}
