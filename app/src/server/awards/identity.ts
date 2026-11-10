/**
 * Award identity & dedupe keys (Stage 3a, design v2 §3).
 *
 * source_id is evidence — never identity. Identity is computed
 * deterministically from portal-specific fields, in three tiers:
 *
 *   tier 1: portal's own award/notice id          → "p:<id>"
 *   tier 2: official reference + institution      → "r:<ref>|<institution>"
 *   tier 3: fallback hash(portal|tender|title|date) → "f:<md5>"
 *
 * The same notice re-ingested (even from a NEW source row) produces the same
 * key; distinct notices produce distinct keys. Lot keys combine lot number
 * with the normalized winner name; when the portal publishes NO lot number,
 * a hash of the lot's title + scope keeps distinct lots (e.g. the same
 * winner awarded several unnumbered lots) from collapsing into one row,
 * while identical re-ingestion still dedupes.
 *
 * DOCUMENTED LIMITATION: an unnumbered lot whose title AND scope are both
 * unpublished carries no distinguishing information beyond the winner name.
 * Two such lots for the same winner are INDISTINGUISHABLE and dedupe onto
 * one row. We never invent identity — without an official lot identifier,
 * content-free lots cannot be separated (safe direction: no duplicates).
 */

import { createHash } from "node:crypto";

const norm = (s: string) => s.trim().toLowerCase().replace(/\s+/g, " ");
const md5 = (s: string) => createHash("md5").update(s).digest("hex");

export function awardIdentityKey(input: {
  portalAwardId?: string | null;
  noticeRef?: string | null;
  institution: string;
  tenderId?: string | null;
  title: string;
  publishedAt?: string | null;
}): string {
  if (input.portalAwardId?.trim()) return `p:${norm(input.portalAwardId)}`;
  if (input.noticeRef?.trim()) return `r:${norm(input.noticeRef)}|${norm(input.institution)}`;
  return `f:${md5(`${input.tenderId ?? ""}|${norm(input.title)}|${input.publishedAt ?? ""}`)}`;
}

export function awardLotKey(input: {
  lotNumber?: string | null;
  winnerNameRaw?: string | null;
  title?: string | null;
  scope?: string | null;
}): string {
  const lotNumber = norm(input.lotNumber ?? "");
  const winner = norm(input.winnerNameRaw ?? "");
  if (lotNumber) return `${lotNumber}|${winner}`;
  // No published lot number: the same winner can be awarded several distinct
  // unnumbered lots — distinguish them by title/scope so they never collapse.
  return `|${winner}|${md5(`${norm(input.title ?? "")}|${norm(input.scope ?? "")}`)}`;
}

export function requirementIdentityKey(input: {
  buyerCompanyId: string;
  categorySlug: string;
  description: string;
  awardLotId?: string | null;
}): string {
  return md5(
    `${input.buyerCompanyId}|${input.categorySlug}|${norm(input.description)}|${input.awardLotId ?? ""}`,
  );
}
