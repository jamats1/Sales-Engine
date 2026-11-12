/**
 * Historical MIME-corruption repair (Phase 7 regression coverage).
 *
 * This exists because an earlier ad-hoc repair pass fed mailparser a
 * truncated copy of a message's raw MIME source and saved the result
 * without checking the *whole* output — a 7+ day visible-text decode would
 * look fine while a later section decoded to replacement-character noise.
 * This module makes the two guarantees that failure violated into actual,
 * tested code rather than operator discipline:
 *
 *  1. Refuse to reprocess source that looks incomplete (missing its closing
 *     MIME boundary) rather than silently decoding a truncated fragment.
 *  2. Back up the pre-repair value to `audit_events` before overwriting it,
 *     so a bad repair is always reversible.
 */
import { getRepository } from "@/server/db";
import { parseMimeEmail } from "./mime-parser";

export type RepairStatus =
  | "repaired"
  | "already_clean"
  | "rejected_incomplete_source"
  | "rejected_output_still_corrupted"
  | "message_not_found";

export interface RepairResult {
  id: string;
  status: RepairStatus;
  reason?: string;
}

/**
 * Heuristic completeness check: if the raw source declares a MIME boundary,
 * require its closing delimiter ("--boundary--") to also be present. A
 * message truncated mid-stream (the original bug) is missing it.
 */
export function looksLikeCompleteMimeSource(rawSource: string): boolean {
  const boundaryMatch = rawSource.match(/boundary\s*=\s*"?([^";\r\n]+)"?/i);
  if (!boundaryMatch) return true; // not multipart — nothing to truncate mid-structure
  const boundary = boundaryMatch[1];
  return rawSource.includes(`--${boundary}--`);
}

/** True if decoded text still shows either corruption symptom we've seen in production. */
export function looksCorrupted(text: string): boolean {
  if (!text || text.trim().length === 0) return true;
  if (text.includes("�")) return true; // mass charset-decode corruption
  if (/Content-Type:|Content-Transfer-Encoding:|boundary=/i.test(text)) return true; // raw MIME leaked through
  return false;
}

/**
 * Reprocess one stored message from a COMPLETE raw source (e.g. freshly
 * re-fetched from the mailbox by Message-ID). Never guesses: rejects
 * incomplete input, and rejects output that still looks corrupted, instead
 * of saving a "best effort" result.
 */
export async function repairMessageFromRawSource(
  messageId: string,
  rawSource: string,
  opts: { actorEmail?: string | null } = {},
): Promise<RepairResult> {
  const repo = getRepository();
  const current = await repo.getMessage(messageId);
  if (!current) return { id: messageId, status: "message_not_found" };

  if (!looksLikeCompleteMimeSource(rawSource)) {
    return {
      id: messageId,
      status: "rejected_incomplete_source",
      reason: "raw source is missing its closing MIME boundary — looks truncated; refusing to reprocess",
    };
  }

  const parsed = await parseMimeEmail(rawSource);
  const cleaned = parsed.bodyText;

  if (looksCorrupted(cleaned)) {
    return {
      id: messageId,
      status: "rejected_output_still_corrupted",
      reason: "decoded output still contains replacement characters or raw MIME artifacts",
    };
  }

  if (current.bodyText === cleaned) {
    return { id: messageId, status: "already_clean" };
  }

  // Preserve the original value BEFORE overwriting it, so this repair is
  // always reversible by reading it back out of audit_events.
  await repo.insertAuditEvent({
    actorId: null,
    brandId: current.brandId,
    entity: "email_messages",
    entityId: messageId,
    action: "mime_repair_backup",
    metadata: {
      actor: opts.actorEmail ?? "system:mime-repair",
      previous_body_text: current.bodyText,
      previous_length: current.bodyText.length,
    },
  });

  await repo.updateMessageBodyText(messageId, cleaned);
  return { id: messageId, status: "repaired" };
}
