import { z } from "zod";
import { getAiProvider } from "@/server/ai/registry";
import type { AiClassification, CampaignTone } from "./types";
import { AI_CLASSIFICATIONS } from "./types";

/**
 * Email AI — built on the EXISTING AI provider configuration
 * (AI_PROVIDER + MOONSHOT_API_KEY / DEEPSEEK_API_KEY). When no provider is
 * configured (AI_PROVIDER=none) every function degrades honestly: drafts
 * return null (caller keeps the manual text) and classification returns
 * "needs_review" — never an invented result.
 *
 * Anti-fabrication rules are prompt-enforced and structurally reinforced:
 * the model is given ONLY facts from the CRM, and personalization variables
 * it cannot fill are left as template placeholders.
 */

const TONE_GUIDE: Record<CampaignTone, string> = {
  professional: "formal, courteous, precise business English",
  conversational: "warm, natural, short sentences, one human touch",
  executive: "very brief, outcome-focused, respectful of senior time",
  technical: "specific, specification-oriented, evidence-based",
  commercial: "benefit-led, direct, low jargon, clear next step",
};

export interface DraftContext {
  contactName: string | null;
  title: string | null;
  companyName: string | null;
  industry: string | null;
  country: string | null;
  website: string | null;
  companyDescription: string | null;
  offering: string;
  tone: CampaignTone;
  stepIndex: number;
  previousBody?: string | null;
  /** For AI-expenditure tracking (roadmap P1 #6) — optional, logging-only. */
  brandId?: string | null;
}

const draftSchema = z.object({
  subject: z.string().min(3).max(200),
  body: z.string().min(10).max(8000),
});

export async function generateDraft(ctx: DraftContext): Promise<{ subject: string; body: string } | null> {
  const ai = getAiProvider();
  if (ai.name === "none" || !ai.isConfigured()) return null;
  const isFollowUp = ctx.stepIndex > 0;
  const system = `You write B2B cold-outreach emails for a sales intelligence platform.
Rules:
- Use ONLY the prospect facts provided below. Never invent company facts, past interactions, mutual connections or claims of a relationship.
- Do not expose internal research notes; write only what a recipient may read.
- Honour the required tone.
- Output strict JSON: {"subject":"...","body":"..."}. No markdown fences.
- Body must be under 180 words, plain text, with a single clear call to action.`;
  const user = `Tone: ${TONE_GUIDE[ctx.tone]}
Our offering: ${ctx.offering}
${isFollowUp ? `Previous email in sequence:\n${ctx.previousBody ?? ""}\nWrite follow-up #${ctx.stepIndex + 1}: add new value, no guilt-tripping.\n` : "Write the initial introduction.\n"}
Recipient:
- Name: ${ctx.contactName ?? "unknown"}
- Title: ${ctx.title ?? "unknown"}
- Company: ${ctx.companyName ?? "unknown"}
- Industry: ${ctx.industry ?? "unknown"}
- Country: ${ctx.country ?? "unknown"}
- Website: ${ctx.website ?? "unknown"}
- About: ${ctx.companyDescription ?? "unknown"}`;
  const raw = await ai.complete({ system, user, json: true, brandId: ctx.brandId, feature: "personalization" });
  if (!raw) return null;
  try {
    const parsed = draftSchema.parse(JSON.parse(raw));
    return parsed;
  } catch {
    return null;
  }
}

const classificationSchema = z.object({
  classification: z.enum(AI_CLASSIFICATIONS as [AiClassification, ...AiClassification[]]),
  confidence: z.number().min(0).max(1),
  summary: z.string().max(300),
  recommended_action: z.string().max(300),
});

export interface ClassificationResult {
  classification: AiClassification;
  confidence: number;
  summary: string;
  recommendedAction: string;
}

export async function classifyReply(input: {
  fromAddress: string;
  subject: string;
  bodyText: string;
  campaignOffering?: string | null;
  /** For AI-expenditure tracking (roadmap P1 #6) — optional, logging-only. */
  brandId?: string | null;
}): Promise<ClassificationResult> {
  const fallback: ClassificationResult = {
    classification: "needs_review",
    confidence: 0,
    summary: "No AI provider configured — routed to human review.",
    recommendedAction: "Review and respond manually.",
  };
  const ai = getAiProvider();
  if (ai.name === "none" || !ai.isConfigured()) return fallback;
  const system = `You classify replies to B2B outreach emails.
Categories: ${AI_CLASSIFICATIONS.join(", ")}.
Rules:
- "needs_review" when uncertain (confidence < 0.55 effectively) or the message is unclear, automated in a non-OOO way, or in an unsupported language context.
- "rfq" only when the sender asks for a quotation or formal pricing proposal.
- Never invent intent not expressed in the message.
Output strict JSON: {"classification":"...","confidence":0.0-1.0,"summary":"max 2 sentences","recommended_action":"concrete next step"}`;
  const user = `Offering context: ${input.campaignOffering ?? "B2B product/service inquiry"}
From: ${input.fromAddress}
Subject: ${input.subject}
Body:
${input.bodyText.slice(0, 4000)}`;
  try {
    const raw = await ai.complete({ system, user, json: true, fast: true, brandId: input.brandId, feature: "reply_classification" });
    if (!raw) return fallback;
    const parsed = classificationSchema.parse(JSON.parse(raw));
    const confidence = Math.round(parsed.confidence * 1000) / 1000;
    return {
      classification: confidence < 0.55 ? "needs_review" : parsed.classification,
      confidence,
      summary: parsed.summary,
      recommendedAction: parsed.recommended_action,
    };
  } catch {
    return { ...fallback, summary: "AI output was unparseable — routed to human review." };
  }
}

/** Company-research summary for the reply composer sidebar. */
export async function summarizeResearch(facts: string[]): Promise<string | null> {
  const ai = getAiProvider();
  if (ai.name === "none" || !ai.isConfigured() || !facts.length) return null;
  const raw = await ai.complete({
    system: "Summarize the provided company research bullets into 3 concise sentences for a salesperson preparing a call. Facts only; no speculation. Plain text.",
    user: facts.slice(0, 20).join("\n- "),
  });
  return raw ? raw.trim().slice(0, 600) : null;
}
