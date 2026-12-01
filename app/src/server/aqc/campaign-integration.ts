import { z } from "zod";
import type { AiProvider } from "@/server/ai/types";
import type {
  CompanyDetail, CompanyProductMatchItem, ContactListItem, PersonalizedEmailDraftItem, Repository,
} from "@/server/db/types";
import type { CompanyClassification } from "./classify";

/**
 * Autonomous campaign preparation (Phase 8.2, section 8). Once the AQC
 * autopilot auto-qualifies a company, this picks the one existing campaign
 * (of the 5 built in Phase 7) that actually fits it, adds its approved
 * contacts as recipients (duplicate/suppression handling already lives in
 * repo.addCampaignRecipients), and writes ONE personalized draft — all
 * sitting for human review exactly like every other draft. Nothing here
 * sends anything; external sending stays behind the existing authorization
 * gate.
 */

const MINING_HINTS = /mining|mineral|platinum|gold|coal|smelt|metallurg|quarrying/i;
const METROLOGY_HINTS = /metrology|calibration|precision engineering|dimensional inspection|machine tool/i;
const METROLOGY_CATEGORIES = new Set([
  "Coordinate & Video Measuring Machines", "Laser Trackers & Interferometers",
  "Surface & Dimensional Profilometers", "Dimensional Calibrators & Length/Thread Standards",
  "Semiconductor Wafer Inspection Systems",
]);

/** Deterministic mapping from the 8.1 classification + real evidence text
 *  onto one of the 5 existing campaign names — never a new campaign, never
 *  a guess disconnected from what was actually matched. */
export function pickCampaignName(
  classification: CompanyClassification,
  detail: Pick<CompanyDetail, "industry" | "buyerType" | "displayName">,
  matches: CompanyProductMatchItem[],
): string | null {
  if (classification === "qualified_distributor_prospect") return "Campaign — Laboratory equipment distributors";
  if (classification === "qualified_institutional_prospect") return "Campaign — Universities and research institutions";
  if (classification !== "qualified_end_user_prospect") return null;

  const text = `${detail.industry ?? ""} ${detail.buyerType ?? ""} ${detail.displayName}`;
  const strongCategories = matches.filter((m) => m.classification === "strong_fit").map((m) => m.productCategory);
  if (MINING_HINTS.test(text)) return "Campaign — Mining and material-testing laboratories";
  if (METROLOGY_HINTS.test(text) || strongCategories.some((c) => METROLOGY_CATEGORIES.has(c))) {
    return "Campaign — Metrology and engineering companies";
  }
  return "Campaign — Industrial testing laboratories";
}

/** A real, approved, named-or-fallback contact — never a rejected or
 *  still-pending one — is who a draft and a recipient row may go to. */
export function pickBestContact(contacts: ContactListItem[]): ContactListItem | null {
  const approved = contacts.filter((c) => c.reviewStatus === "approved" && !!c.email);
  if (approved.length === 0) return null;
  const named = approved.find((c) => c.flags.includes("aqc_confirmed_decision_maker"));
  if (named) return named;
  const unconfirmedNamed = approved.find((c) => c.flags.includes("aqc_unconfirmed_named_contact"));
  if (unconfirmedNamed) return unconfirmedNamed;
  return approved[0]!;
}

const draftSchema = z.object({ subject: z.string().min(3).max(200), body: z.string().min(10).max(8000) });

export interface PersonalizedDraftResult { subject: string; body: string; basis: string }

/** Mirrors generateDraft's (src/server/email/ai.ts) anti-fabrication style,
 *  but anchored to a REAL matched product category and REAL catalog URL
 *  instead of a generic "offering" string — distributor vs end-user framing
 *  is explicit, and the model is never given room to invent a requirement,
 *  price or certification. */
export async function generatePersonalizedDraft(
  ai: AiProvider,
  input: {
    companyName: string; industry: string | null; country: string | null; website: string | null;
    companyDescription: string | null; isDistributor: boolean;
    contactName: string | null; contactTitle: string | null;
    matchedCategory: string; catalogName: string; catalogUrl: string | null; matchReasoning: string;
    /** For AI-expenditure tracking (roadmap P1 #6) — optional, logging-only. */
    brandId?: string | null;
  },
): Promise<PersonalizedDraftResult | null> {
  if (ai.name === "none" || !ai.isConfigured()) return null;
  const framing = input.isDistributor
    ? "This company is a potential DISTRIBUTOR/reseller — propose dealer terms, not an end-user sale."
    : "This company is a potential DIRECT BUYER/end user — propose a direct evaluation, not a dealer relationship.";
  const system = `You write a single B2B cold-outreach email for Soley B2B (laboratory & measurement equipment supplier).
Rules:
- Use ONLY the facts given below. Never invent requirements, pricing, certifications, specifications, past contact, or mutual connections.
- ${framing}
- Reference the real matched product category and mention the catalog is attached/linked — do not describe products not in the given category.
- Output strict JSON: {"subject":"...","body":"..."}. No markdown fences.
- Body under 160 words, plain text, one clear call to action (reply to arrange a short call or request the full catalog).`;
  const user = `Recipient: ${input.contactName ?? "the purchasing/technical team"}${input.contactTitle ? ` (${input.contactTitle})` : ""}
Company: ${input.companyName}
Industry: ${input.industry ?? "unknown"}
Country: ${input.country ?? "unknown"}
Website: ${input.website ?? "unknown"}
About (from our own research, verbatim-sourced): ${input.companyDescription ?? "unknown"}
Matched Soley product category: ${input.matchedCategory} (catalog: ${input.catalogName}${input.catalogUrl ? `, ${input.catalogUrl}` : ""})
Why this match was made: ${input.matchReasoning}`;
  const raw = await ai.complete({ system, user, json: true, brandId: input.brandId, feature: "aqc_personalization" });
  if (!raw) return null;
  try {
    const parsed = draftSchema.parse(JSON.parse(raw));
    return {
      ...parsed,
      basis: `${input.isDistributor ? "Distributor" : "End-user"} framing. Matched on "${input.matchedCategory}" (${input.catalogName}). ${input.matchReasoning}`,
    };
  } catch {
    return null;
  }
}

export interface CampaignPrepResult {
  campaignName: string | null;
  recipientAdded: boolean;
  recipientDuplicate: boolean;
  recipientSuppressed: boolean;
  draftCreated: boolean;
  skippedReason: string | null;
}

/** Orchestrates one newly-qualified company into campaign + draft, reusing
 *  existing repo methods end to end (addCampaignRecipients already prevents
 *  duplicate recipients and respects unsubscribes; a pre-check here prevents
 *  duplicate DRAFTS on re-runs). Never sends anything. */
export async function prepareCampaignForCompany(
  repo: Repository, ai: AiProvider, brandId: string,
  detail: CompanyDetail, classification: CompanyClassification, matches: CompanyProductMatchItem[],
  contacts: ContactListItem[], campaignIdByName: Map<string, string>,
): Promise<CampaignPrepResult> {
  const campaignName = pickCampaignName(classification, detail, matches);
  if (!campaignName) return { campaignName: null, recipientAdded: false, recipientDuplicate: false, recipientSuppressed: false, draftCreated: false, skippedReason: "classification has no campaign mapping" };
  const campaignId = campaignIdByName.get(campaignName);
  if (!campaignId) return { campaignName, recipientAdded: false, recipientDuplicate: false, recipientSuppressed: false, draftCreated: false, skippedReason: `campaign "${campaignName}" not found` };

  const strong = matches.filter((m) => m.classification === "strong_fit");
  const best = strong[0];
  if (!best) return { campaignName, recipientAdded: false, recipientDuplicate: false, recipientSuppressed: false, draftCreated: false, skippedReason: "no strong product match to anchor a draft" };

  const contact = pickBestContact(contacts);
  let recipientAdded = false, recipientDuplicate = false, recipientSuppressed = false;
  if (contact) {
    const r = await repo.addCampaignRecipients(campaignId, [contact.id]);
    recipientAdded = r.added > 0; recipientDuplicate = r.duplicates > 0; recipientSuppressed = r.suppressed > 0;
  }

  const existingDrafts = await repo.listPersonalizedEmailDrafts(brandId, { companyId: detail.id, campaignId });
  if (existingDrafts.some((d: PersonalizedEmailDraftItem) => d.reviewStatus !== "rejected")) {
    return { campaignName, recipientAdded, recipientDuplicate, recipientSuppressed, draftCreated: false, skippedReason: "a non-rejected draft already exists for this company+campaign" };
  }

  const isDistributor = classification === "qualified_distributor_prospect";
  // A role-inbox fallback or an email-local-part mistaken for a name is not
  // a real person to address by name — let the prompt's own generic
  // "purchasing/technical team" fallback handle the greeting instead.
  const hasRealName = !!contact && !contact.flags.includes("aqc_role_inbox_fallback") && !contact.flags.includes("aqc_name_is_email_artifact");
  const draft = await generatePersonalizedDraft(ai, {
    companyName: detail.displayName, industry: detail.industry, country: detail.countryCode,
    website: detail.website, companyDescription: detail.description, isDistributor,
    contactName: hasRealName ? contact!.fullName : null, contactTitle: hasRealName ? contact?.publishedTitle ?? null : null,
    matchedCategory: best.productCategory, catalogName: best.productCatalogName,
    catalogUrl: best.productSourceUrl, matchReasoning: best.reasoning,
    brandId,
  });
  if (!draft) return { campaignName, recipientAdded, recipientDuplicate, recipientSuppressed, draftCreated: false, skippedReason: "AI draft generation unavailable or failed" };

  await repo.createPersonalizedEmailDraft({
    brandId, companyId: detail.id, contactId: contact?.id ?? null, campaignId,
    subject: draft.subject, body: draft.body, basis: draft.basis,
  });
  return { campaignName, recipientAdded, recipientDuplicate, recipientSuppressed, draftCreated: true, skippedReason: null };
}
