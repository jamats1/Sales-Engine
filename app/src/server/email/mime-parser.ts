/**
 * MIME email parser — handles multipart, base64, quoted-printable, and charset decoding.
 * Uses mailparser (nodemailer's sibling) for robust, production-grade parsing.
 */
import { simpleParser, type ParsedMail } from "mailparser";
import sanitizeHtml from "sanitize-html";

export interface ParsedEmail {
  /** Decoded plain-text body (preferred for display) */
  bodyText: string;
  /** Sanitized HTML body (for rich rendering when text/plain unavailable) */
  bodyHtml: string | null;
  /** Original raw MIME source (preserved for debugging/recovery) */
  rawSource: string;
  /** Sender address */
  fromAddress: string;
  /** Recipient addresses */
  toAddresses: string[];
  /** CC addresses */
  ccAddresses: string[];
  /** Subject line */
  subject: string;
  /** Message-ID header */
  messageId: string;
  /** In-Reply-To header (for threading) */
  inReplyTo: string | null;
  /** References headers (for threading) */
  references: string[];
  /** Date header as ISO string */
  date: string;
  /** Attachments metadata (not stored inline) */
  attachments: AttachmentMeta[];
  /**
   * Decoded content of a `message/delivery-status` MIME part, when present
   * (RFC 3464). mailparser surfaces this structured part through the same
   * `attachments` array as a real file attachment would appear, keyed by
   * its content-type — this is the one place in the message that machine-
   * readable bounce fields (Action/Status/Final-Recipient) live, as
   * opposed to the free-text, MTA-specific prose in the human-readable
   * part. Null for an ordinary email.
   */
  deliveryStatusText: string | null;
  /**
   * True whenever the message's own top-level Content-Type header asserts
   * `multipart/report; report-type=delivery-status` — independent of
   * whether `deliveryStatusText` was successfully extracted. A malformed
   * or truncated DSN still trips this: the envelope itself is the
   * machine-readable signal "this is automated, not a human reply," even
   * when the specific Action/Status fields inside couldn't be parsed.
   */
  isDeliveryStatusNotification: boolean;
}

export interface AttachmentMeta {
  filename: string;
  contentType: string;
  size: number;
  content: Buffer;
}

const SANITIZE_CONFIG: sanitizeHtml.IOptions = {
  allowedTags: [
    "p", "br", "b", "i", "u", "em", "strong", "a", "ul", "ol", "li",
    "blockquote", "pre", "code", "span", "div", "h1", "h2", "h3", "h4",
    "h5", "h6", "table", "thead", "tbody", "tr", "th", "td", "img",
    "sub", "sup", "strike", "s", "font", "center", "hr",
  ],
  allowedAttributes: {
    a: ["href", "title", "target", "rel"],
    img: ["src", "alt", "width", "height"],
    td: ["colspan", "rowspan", "align", "valign"],
    th: ["colspan", "rowspan", "align", "valign"],
    font: ["size", "color", "face"],
    div: ["align"],
    table: ["border", "cellpadding", "cellspacing", "width"],
    "*": ["style", "class"],
  },
  allowedSchemes: ["http", "https", "mailto", "tel", "data"],
  allowedSchemesByTag: {
    img: ["http", "https", "data", "cid"],
  },
  allowedSchemesAppliedToAttributes: ["href", "src"],
  disallowedTagsMode: "discard",
  // Block script execution — scripts are not in allowedTags so they're discarded
  // Remove dangerous attributes
  transformTags: {
    // Strip event handlers and javascript: URLs
    "*": (tagName, attribs) => {
      const cleaned: Record<string, string> = {};
      for (const [key, value] of Object.entries(attribs)) {
        const lowerKey = key.toLowerCase();
        const lowerValue = value.toLowerCase().trim();
        // Block event handlers
        if (lowerKey.startsWith("on")) continue;
        // Block javascript: URLs
        if ((lowerKey === "href" || lowerKey === "src") && lowerValue.startsWith("javascript:")) continue;
        // Block data: URLs except images
        if (lowerKey === "href" && lowerValue.startsWith("data:")) continue;
        cleaned[key] = value;
      }
      return { tagName, attribs: cleaned };
    },
  },
};

/**
 * Parse a raw MIME email string into structured, decoded components.
 * Handles multipart/alternative, multipart/mixed, base64, quoted-printable,
 * nested multiparts, and various charsets.
 */
export async function parseMimeEmail(rawSource: string): Promise<ParsedEmail> {
  let parsed: ParsedMail;
  try {
    parsed = await simpleParser(rawSource, {
      // Keep attachments separate from body
      skipHtmlToText: false,
      skipTextToHtml: false,
    });
  } catch (err) {
    // Fallback for malformed MIME: treat entire source as text
    console.error("[parseMimeEmail] MIME parse failed, using raw fallback:", err);
    return {
      bodyText: rawSource.slice(0, 50_000),
      bodyHtml: null,
      rawSource: rawSource.slice(0, 100_000),
      fromAddress: "unknown",
      toAddresses: [],
      ccAddresses: [],
      subject: "",
      messageId: `fallback-${Date.now()}`,
      inReplyTo: null,
      references: [],
      date: new Date().toISOString(),
      attachments: [],
      deliveryStatusText: null,
      isDeliveryStatusNotification: false,
    };
  }

  // Extract sender
  const fromValue = parsed.from;
  const fromAddress = Array.isArray(fromValue)
    ? (fromValue[0] as { address?: string } | undefined)?.address ?? "unknown"
    : (fromValue as { value?: { address?: string }[] } | undefined)?.value?.[0]?.address ?? "unknown";

  // Extract recipients
  const toValue = parsed.to as { value?: { address?: string }[] } | undefined;
  const ccValue = parsed.cc as { value?: { address?: string }[] } | undefined;
  const toAddresses = (toValue?.value ?? []).map((a) => a.address ?? "").filter(Boolean);
  const ccAddresses = (ccValue?.value ?? []).map((a) => a.address ?? "").filter(Boolean);

  // Extract threading headers
  const inReplyTo = parsed.inReplyTo ?? null;
  const references = Array.isArray(parsed.references)
    ? parsed.references
    : parsed.references
      ? [parsed.references]
      : [];

  // Date
  const date = parsed.date ? parsed.date.toISOString() : new Date().toISOString();

  // Body extraction strategy:
  // 1. Prefer text/plain (already decoded by mailparser)
  // 2. If only HTML exists, sanitize it and extract text
  // 3. If both exist, use text/plain and keep sanitized HTML for rich display
  const p = parsed as unknown as Record<string, unknown>;
  let bodyText = (p.text as string | undefined) ?? "";
  let bodyHtml: string | null = typeof p.html === "string" ? (p.html as string) : null;

  // Sanitize HTML if present
  if (bodyHtml) {
    bodyHtml = sanitizeHtml(bodyHtml, SANITIZE_CONFIG);
  }

  // If no text body but HTML exists, extract text from sanitized HTML
  if (!bodyText && bodyHtml) {
    bodyText = htmlToText(bodyHtml);
  }

  // Truncate to prevent oversized payloads
  bodyText = bodyText.slice(0, 50_000);
  if (bodyHtml) bodyHtml = bodyHtml.slice(0, 100_000);

  // Extract attachments - excluding ones mailparser marks `related` (an
  // inline image referenced by cid: inside the HTML body itself, e.g. a
  // signature logo), which are not something a person would recognize as
  // "an attachment" to download, just part of the rendered message.
  const attachments: AttachmentMeta[] = (parsed.attachments ?? [])
    .filter((a) => !a.related)
    .map((a) => ({
      filename: a.filename ?? a.contentDisposition ?? "attachment",
      contentType: a.contentType ?? "application/octet-stream",
      size: a.size ?? a.content?.length ?? 0,
      content: a.content as Buffer,
    }));

  const { envelopeAssertsDsn, text: deliveryStatusText } = extractDeliveryStatusText(parsed, rawSource);

  return {
    bodyText,
    bodyHtml,
    rawSource: rawSource.slice(0, 100_000),
    fromAddress,
    toAddresses,
    ccAddresses,
    subject: parsed.subject ?? "",
    messageId: parsed.messageId ?? `fallback-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
    inReplyTo,
    references,
    date,
    attachments,
    deliveryStatusText,
    isDeliveryStatusNotification: envelopeAssertsDsn,
  };
}

/**
 * RFC 3464: a delivery-status notification carries a `message/delivery-
 * status` part — the one place Action:/Status:/Final-Recipient: fields
 * follow a fixed grammar, rather than the free, MTA-specific prose in the
 * human-readable text/plain part.
 *
 * Found by direct testing that mailparser only lifts this part into its
 * own `.attachments` entry when the MTA set an explicit Content-
 * Disposition header on it — real-world DSNs (confirmed against both the
 * RFC 3464 examples and common MTA output) typically do NOT set one, so
 * mailparser instead silently folds its content into the plain-text body.
 * Falling back to parsing the raw MIME structure directly, using the
 * boundary mailparser already told us about in the top-level Content-
 * Type header, catches that common case too.
 */
function extractDeliveryStatusText(parsed: ParsedMail, rawSource: string): { envelopeAssertsDsn: boolean; text: string | null } {
  const fromAttachment = (parsed.attachments ?? []).find(
    (a) => (a.contentType ?? "").toLowerCase() === "message/delivery-status",
  );
  if (fromAttachment?.content) {
    return { envelopeAssertsDsn: true, text: fromAttachment.content.toString("utf8").slice(0, 20_000) };
  }

  const ct = parsed.headers.get("content-type") as { value?: string; params?: Record<string, string> } | undefined;
  const envelopeAssertsDsn = !!ct
    && (ct.value ?? "").toLowerCase() === "multipart/report"
    && (ct.params?.["report-type"] ?? "").toLowerCase() === "delivery-status";
  if (!envelopeAssertsDsn) return { envelopeAssertsDsn: false, text: null };

  const boundary = ct!.params?.boundary;
  if (!boundary) return { envelopeAssertsDsn: true, text: null };

  const parts = rawSource.split(`--${boundary}`);
  for (const part of parts) {
    const trimmed = part.replace(/^\r?\n/, "");
    const headerEnd = trimmed.search(/\r?\n\r?\n/);
    if (headerEnd === -1) continue;
    const headerBlock = trimmed.slice(0, headerEnd);
    if (!/^content-type:\s*message\/delivery-status/im.test(headerBlock)) continue;
    const body = trimmed.slice(headerEnd).replace(/^\r?\n\r?\n/, "");
    return { envelopeAssertsDsn: true, text: body.slice(0, 20_000).trim() };
  }
  // The envelope claims a DSN, but no part with the expected content-type
  // was found (e.g. a non-conformant or truncated multipart body). Still
  // flagged as a DSN at the envelope level — callers must treat this as
  // "automated, not a reply" even with no parseable Action/Status.
  return { envelopeAssertsDsn: true, text: null };
}

/**
 * Minimal HTML-to-text converter for fallback when only HTML body exists.
 * Strips tags but preserves paragraphs and line breaks.
 */
function htmlToText(html: string): string {
  return html
    // Replace block elements with newlines
    .replace(/<\/?(?:p|div|br|li|tr)\b[^>]*>/gi, "\n")
    .replace(/<\/?(?:h[1-6]|blockquote|pre)\b[^>]*>/gi, "\n\n")
    // Remove all remaining tags
    .replace(/<[^>]+>/g, "")
    // Decode common HTML entities
    .replace(/&nbsp;/g, " ")
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    // Collapse excessive whitespace
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}
