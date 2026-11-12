/**
 * RFC 3464 delivery-status-notification parsing — the structured,
 * machine-readable per-recipient block, not free MTA prose.
 *
 * Deliberately conservative: a field this can't confidently parse comes
 * back null, never a guess. Callers must treat a null `action`/`permanent`
 * as "not a confirmed, actionable DSN" and fall back to ordinary handling
 * rather than suppressing anything.
 */

export type DsnAction = "failed" | "delayed" | "delivered" | "relayed" | "expanded";

export interface ParsedDsn {
  action: DsnAction | null;
  /** Enhanced status code, e.g. "5.1.1" or "4.4.1" — the authority for
   * permanent vs. temporary, independent of (and more reliable than) the
   * SMTP reply text some MTAs also include. */
  statusCode: string | null;
  /** true for a 5.x.x status, false for 4.x.x, null if unknown/unparsed. */
  permanent: boolean | null;
  /** The address RFC 3464 says failed, straight from the structured field —
   * still only a CLAIM from the far end. Callers must cross-check this
   * against an address we ourselves recorded as sent-to before acting on
   * it; this module never asserts trust on its own. */
  claimedRecipient: string | null;
}

/** One "per-message" DSN field block can contain multiple "per-recipient"
 * blocks (one per failed address) separated by a blank line. We parse all
 * of them and return the first with a recognized Action — multi-recipient
 * bounces in one DSN are rare for this app's one-recipient-per-send model,
 * and picking the first match deterministically is safer than silently
 * merging conflicting statuses from several blocks. */
export function parseDeliveryStatus(dsnText: string): ParsedDsn {
  const empty: ParsedDsn = { action: null, statusCode: null, permanent: null, claimedRecipient: null };
  if (!dsnText || !dsnText.trim()) return empty;

  const blocks = dsnText.split(/\r?\n\r?\n/).map((b) => b.trim()).filter(Boolean);
  for (const block of blocks) {
    const action = matchField(block, "Action")?.toLowerCase() as DsnAction | undefined;
    if (!action || !["failed", "delayed", "delivered", "relayed", "expanded"].includes(action)) continue;

    const statusRaw = matchField(block, "Status");
    const statusCode = statusRaw && /^\d\.\d{1,3}\.\d{1,3}$/.test(statusRaw) ? statusRaw : null;
    const permanent = statusCode ? statusCode.startsWith("5.") : null;

    const recipientField = matchField(block, "Final-Recipient") ?? matchField(block, "Original-Recipient");
    const claimedRecipient = recipientField ? extractAddress(recipientField) : null;

    return { action, statusCode, permanent, claimedRecipient };
  }
  return empty;
}

/** Matches a single "Field: value" line (case-insensitive field name),
 * tolerating the optional address-type prefix mailers use on some fields
 * (e.g. "Final-Recipient: rfc822;user@example.com"). Returns the raw value
 * as-is — callers normalize further (extractAddress, status regex). */
function matchField(block: string, field: string): string | null {
  const re = new RegExp(`^${field}\\s*:\\s*(.+)$`, "im");
  const m = block.match(re);
  return m ? m[1]!.trim() : null;
}

/** Pulls an email address out of a DSN field value, which may be a bare
 * address, an "rfc822;address" pair, or wrapped in angle brackets. */
function extractAddress(value: string): string | null {
  const withoutType = value.replace(/^[a-z0-9-]+\s*;\s*/i, "");
  const angleMatch = withoutType.match(/<([^<>\s]+@[^<>\s]+)>/);
  const bare = angleMatch?.[1] ?? withoutType.trim();
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(bare) ? bare.toLowerCase() : null;
}
