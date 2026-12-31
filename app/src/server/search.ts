/**
 * Brand-scoped workspace search used by the global command palette.
 *
 * Every lookup is scoped to the authorized active brand. The result is a
 * compact, UI-ready set of groups: companies, contacts, opportunities and
 * inbox threads. Static page results are handled client-side by the palette.
 *
 * No write, no provider call, no audit row: search is a read-only operation.
 */

import type {
  CommercialOpportunity,
  ContactListItem,
  OpportunityStage,
  Repository,
} from "@/server/db/types";

export interface SearchResultItem {
  id: string;
  title: string;
  subtitle: string;
  href: string;
}

export interface WorkspaceSearchResults {
  companies: SearchResultItem[];
  contacts: SearchResultItem[];
  opportunities: SearchResultItem[];
  threads: SearchResultItem[];
}

export const EMPTY_SEARCH_RESULTS: WorkspaceSearchResults = {
  companies: [],
  contacts: [],
  opportunities: [],
  threads: [],
};

const COMPANY_LIMIT = 6;
const CONTACT_LIMIT = 5;
const OPPORTUNITY_LIMIT = 5;
const THREAD_LIMIT = 5;

const STAGE_LABELS: Record<OpportunityStage, string> = {
  discovered: "Discovered",
  researching: "Researching",
  qualified: "Qualified",
  contact_identified: "Contact identified",
  contact_approved: "Contact approved",
  outreach_ready: "Outreach ready",
  rfq_received: "RFQ received",
  sourcing: "Sourcing",
  supplier_matched: "Supplier matched",
  quotation_submitted: "Quotation submitted",
  negotiation: "Negotiation",
  purchase_order: "Purchase order",
  won: "Won",
  lost: "Lost",
};

function includesNeedle(haystack: string | null | undefined, needle: string): boolean {
  return !!haystack && haystack.toLowerCase().includes(needle);
}

function companySubtitle(company: {
  countryCode: string | null;
  industry: string | null;
  website: string | null;
}): string {
  const meta = [company.countryCode, company.industry].filter(Boolean).join(" · ");
  return meta || company.website || "Company";
}

function contactSubtitle(contact: ContactListItem): string {
  return [contact.email, contact.companyName].filter(Boolean).join(" · ") || "Contact";
}

function opportunitySubtitle(opportunity: CommercialOpportunity): string {
  const stage = STAGE_LABELS[opportunity.stage] ?? opportunity.stage.replaceAll("_", " ");
  return [stage, opportunity.nextAction?.trim()].filter(Boolean).join(" · ");
}

function opportunitiesMatching(
  opportunities: CommercialOpportunity[],
  companyNames: Map<string, string>,
  needle: string,
): CommercialOpportunity[] {
  return opportunities
    .filter((opportunity) => {
      const companyName = companyNames.get(opportunity.buyerCompanyId);
      const stageLabel = STAGE_LABELS[opportunity.stage] ?? opportunity.stage;
      return (
        includesNeedle(companyName, needle) ||
        includesNeedle(opportunity.nextAction, needle) ||
        includesNeedle(stageLabel, needle) ||
        includesNeedle(opportunity.origin.replaceAll("_", " "), needle)
      );
    })
    .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))
    .slice(0, OPPORTUNITY_LIMIT);
}

export const SEARCH_LIMITS = {
  companies: COMPANY_LIMIT,
  contacts: CONTACT_LIMIT,
  opportunities: OPPORTUNITY_LIMIT,
  threads: THREAD_LIMIT,
} as const;

export async function searchWorkspace(
  repo: Repository,
  brandId: string,
  rawQuery: string,
): Promise<WorkspaceSearchResults> {
  const query = rawQuery.trim().slice(0, 100);
  if (query.length < 2) return { ...EMPTY_SEARCH_RESULTS };
  const needle = query.toLowerCase();

  // All reads are independent; run them together. Contacts and opportunities
  // have no repository text-search parameter, so they are filtered in-process
  // over bounded brand-scoped lists (1000 contacts / 500 newest opportunities).
  const [companiesPage, contactsPage, opportunityPage, allCompaniesPage, threadPage] =
    await Promise.all([
      repo.listBrandCompanies(brandId, { q: query, limit: COMPANY_LIMIT, sort: "name", dir: "asc" }),
      repo.listContacts(brandId, { limit: 1000 }),
      repo.listOpportunities(brandId, { limit: 500 }),
      repo.listBrandCompanies(brandId, { limit: 1000 }),
      repo.listThreads(brandId, { q: query, limit: THREAD_LIMIT }),
    ]);

  const companyNames = new Map(allCompaniesPage.items.map((company) => [company.id, company.displayName]));

  const companies: SearchResultItem[] = companiesPage.items.slice(0, COMPANY_LIMIT).map((company) => ({
    id: company.id,
    title: company.displayName,
    subtitle: companySubtitle(company),
    href: `/companies/${company.id}`,
  }));

  const contacts: SearchResultItem[] = contactsPage.items
    .filter(
      (contact) =>
        includesNeedle(contact.fullName, needle) ||
        includesNeedle(contact.email, needle) ||
        includesNeedle(contact.companyName, needle),
    )
    .slice(0, CONTACT_LIMIT)
    .map((contact) => ({
      id: contact.id,
      title: contact.fullName,
      subtitle: contactSubtitle(contact),
      href: contact.companyId ? `/companies/${contact.companyId}` : "/contacts",
    }));

  const opportunities: SearchResultItem[] = opportunitiesMatching(
    opportunityPage.items,
    companyNames,
    needle,
  ).map((opportunity) => ({
    id: opportunity.id,
    title: companyNames.get(opportunity.buyerCompanyId) ?? "Unknown buyer",
    subtitle: opportunitySubtitle(opportunity),
    href: `/pipeline/${opportunity.id}`,
  }));

  const threads: SearchResultItem[] = threadPage.items.slice(0, THREAD_LIMIT).map((thread) => {
    const subject = thread.subject?.trim();
    const title = subject || thread.contactName || thread.contactEmail || "Untitled conversation";
    const participant = thread.contactName || thread.contactEmail || null;
    const subtitle = [participant, thread.companyName].filter(Boolean).join(" · ") || "Conversation";
    return {
      id: thread.id,
      title,
      subtitle,
      href: `/inbox/${thread.id}`,
    };
  });

  return { companies, contacts, opportunities, threads };
}
