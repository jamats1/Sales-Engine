/* eslint-disable @typescript-eslint/no-explicit-any --
 * Third-party SDK config blobs (nodemailer/imapflow/provider payloads) are
 * structurally untyped by the providers. */
/**
 * Provider adapter architecture (hybrid email infrastructure).
 * Each adapter DECLARES its capabilities — the campaign engine never
 * assumes identical sending/tracking/inbound behaviour across providers.
 * Adapters are pure transport: no campaign logic lives here.
 */
import type { EmailMailbox, MailboxSecrets, AdapterCapabilities } from "./types";
import { parseDeliveryStatus, type ParsedDsn } from "./bounce";

export interface OutboundEmail {
  to: string;
  subject: string;
  text: string;
  html?: string;
  replyTo?: string;
  headers?: Record<string, string>;
  cc?: string[];
  /** Never echoed back anywhere a recipient could see it - no "Bcc:" header
   *  is ever sent to the mail server; providers that support it put these
   *  addresses on a separate envelope-only API field instead. */
  bcc?: string[];
  /** Only implemented for the smtp adapter (and ses, which reuses it) -
   *  the one actually used in production. The other dormant provider
   *  adapters ignore this for now - see adapters.ts's own note at each. */
  attachments?: { filename: string; content: Buffer; contentType: string }[];
}

export interface NormalizedInbound {
  rfcMessageId: string;
  fromAddress: string;
  toAddresses: string[];
  ccAddresses: string[];
  subject: string;
  bodyText: string;
  inReplyTo: string | null;
  references: string[];
  date: string;
  /**
   * Set whenever the message's own envelope asserts it's an RFC 3464
   * delivery-status notification (multipart/report;report-type=delivery-
   * status) — even if the specific Action/Status fields inside couldn't
   * be parsed, in which case every field here is null except the object
   * itself being present. Null only for an ordinary, non-DSN email.
   * Pure structural fact; no suppression/campaign decision made here.
   */
  dsn: ParsedDsn | null;
  /** Real attachments only - inline/cid-referenced images (e.g. a
   *  signature logo) are filtered out before this point, see
   *  mime-parser.ts. Empty for a message with none, or when the MIME body
   *  couldn't be parsed at all (never fabricated). */
  attachments: { filename: string; contentType: string; size: number; content: Buffer }[];
}

export interface EmailAdapter {
  readonly capabilities: AdapterCapabilities;
  send(mail: OutboundEmail): Promise<{ providerMessageId: string }>;
  /** Verify credentials/connectivity. Throws with a safe message on failure. */
  test(): Promise<void>;
  /** Pull inbound messages since the given IMAP UID cursor (IMAP only). */
  receiveSince?(cursor: string): Promise<{ messages: NormalizedInbound[]; nextCursor: string; backlogRemaining?: number }>;
}

/**
 * The sync cursor is "<uidValidity>:<lastUid>" — a bare numeric string
 * (no colon) is a legacy cursor from before UIDVALIDITY tracking existed,
 * treated as a lastUid with no known prior validity.
 */
function parseSyncCursor(cursor: string): { uidValidity: string | null; lastUid: number } {
  const i = cursor.indexOf(":");
  if (i === -1) return { uidValidity: null, lastUid: Number(cursor || 0) };
  return { uidValidity: cursor.slice(0, i) || null, lastUid: Number(cursor.slice(i + 1) || 0) };
}

const SEND_ONLY: AdapterCapabilities = {
  send: true, receive: false, test: true, trackDelivery: false, trackOpens: false,
  inboundWebhooks: false, oauth: false,
};

function cfg<T>(mailbox: EmailMailbox, key: string, fallback?: T): T {
  const v = (mailbox.providerConfig as Record<string, unknown>)[key];
  return (v === undefined ? fallback : v) as T;
}

function smtpSecurityPort(security: string, port: number): { port: number; secure: boolean; requireTls: boolean } {
  if (security === "ssl") return { port: port || 465, secure: true, requireTls: false };
  if (security === "starttls") return { port: port || 587, secure: false, requireTls: true };
  return { port: port || 25, secure: false, requireTls: false };
}

// ── SMTP/IMAP ─────────────────────────────────────────────────
function smtpAdapter(mailbox: EmailMailbox, secrets: MailboxSecrets): EmailAdapter {
  const c = mailbox.providerConfig as Record<string, unknown>;
  async function transporter() {
    const nodemailer = (await import("nodemailer")).default;
    const s = smtpSecurityPort(String(c.smtp_security ?? "starttls"), Number(c.smtp_port ?? 587));
    return nodemailer.createTransport({
      host: String(c.smtp_host),
      port: s.port,
      secure: s.secure,
      requireTLS: s.requireTls,
      auth: { user: String(c.smtp_user ?? mailbox.emailAddress), pass: secrets.smtp_password ?? "" },
      connectionTimeout: 15_000,
      greetingTimeout: 15_000,
    });
  }
  return {
    capabilities: { ...SEND_ONLY, receive: true, trackDelivery: true },
    async send(mail) {
      const t = await transporter();
      const info = await t.sendMail({
        from: `"${mailbox.name}" <${mailbox.emailAddress}>`,
        to: mail.to, cc: mail.cc, bcc: mail.bcc, subject: mail.subject, text: mail.text, html: mail.html,
        replyTo: mail.replyTo, headers: mail.headers, attachments: mail.attachments,
      });
      return { providerMessageId: String(info.messageId ?? "") };
    },
    async test() {
      const t = await transporter();
      await t.verify();
    },
    async receiveSince(cursor: string) {
      const { ImapFlow } = await import("imapflow");
      const { parseMimeEmail } = await import("./mime-parser");
      const security = String(c.imap_security ?? "ssl");
      const client = new ImapFlow({
        host: String(c.imap_host),
        port: Number(c.imap_port ?? (security === "ssl" ? 993 : 143)),
        secure: security !== "none",
        auth: { user: String(c.imap_user ?? mailbox.emailAddress), pass: secrets.imap_password ?? "" },
        logger: false, socketTimeout: 30_000,
      });
      try {
        await client.connect();
        const lock = await client.getMailboxLock("INBOX");
        try {
          const { uidValidity: storedValidity, lastUid: storedLastUid } = parseSyncCursor(cursor);
          const status = await client.status("INBOX", { uidValidity: true });
          const currentValidity = status && status.uidValidity != null ? String(status.uidValidity) : null;
          // UIDVALIDITY changing means the server reassigned UIDs from
          // scratch (e.g. a mailbox rebuild) — our stored UIDs no longer
          // refer to the same messages, so resume from the start instead
          // of comparing unrelated numbers.
          let lastUid = storedLastUid;
          if (storedValidity && currentValidity && storedValidity !== currentValidity) {
            console.warn(`[receiveSince] UIDVALIDITY changed for ${mailbox.emailAddress} (was ${storedValidity}, now ${currentValidity}) — resetting sync cursor.`);
            lastUid = 0;
          }

          // UID SEARCH, not a sequence-number SEARCH: some IMAP servers
          // (observed on this account's provider) keep a per-session
          // message COUNT that lags behind mail delivered moments earlier,
          // which silently truncates a sequence-number SEARCH to that
          // stale count. Searching by UID is unaffected, and determines
          // "new since cursor" purely from the UID itself — so this no
          // longer depends on \Seen status either, which previously meant
          // a message read by a human (or any other client) before our
          // own sync ran would be skipped forever.
          const uids = (await client.search({ all: true }, { uid: true })) as number[];
          const window = uids.filter((u) => u > lastUid);
          const backlogRemaining = Math.max(0, window.length - 50);
          const messages: NormalizedInbound[] = [];
          let lastProcessedUid = lastUid;
          for (const uid of window.slice(0, 50)) {
            // Fetch full raw message source for proper MIME parsing
            const msg: any = await client.fetchOne(String(uid), { envelope: true, source: true }, { uid: true });
            const env = msg?.envelope;
            if (!env || !msg) {
              // Could not fetch this UID (e.g. expunged between SEARCH and
              // FETCH). Still advance past it — leaving the cursor behind
              // an unfetchable UID would wedge sync on it forever.
              console.warn(`[receiveSince] UID ${uid} matched SEARCH but FETCH returned no envelope for ${mailbox.emailAddress} — skipping.`);
              lastProcessedUid = uid;
              continue;
            }

            const rawSource: string = msg.source?.toString?.() ?? "";
            let bodyText = "";
            let attachments: { filename: string; contentType: string; size: number; content: Buffer }[] = [];
            const MAX_INBOUND_ATTACHMENT_BYTES = 20 * 1024 * 1024;

            let dsn: ParsedDsn | null = null;
            if (rawSource) {
              try {
                // Parse MIME: decodes base64, quoted-printable, handles multipart, charsets
                const parsed = await parseMimeEmail(rawSource);
                bodyText = parsed.bodyText;
                attachments = parsed.attachments
                  .filter((a) => {
                    if (a.size > MAX_INBOUND_ATTACHMENT_BYTES) {
                      console.warn(`[receiveSince] skipping oversized attachment "${a.filename}" (${a.size} bytes) on UID ${uid} for ${mailbox.emailAddress}`);
                      return false;
                    }
                    return true;
                  })
                  .map((a) => ({ filename: a.filename, contentType: a.contentType, size: a.size, content: a.content }));
                // The envelope-level assertion alone is enough to withhold
                // reply-counting/classification — even a malformed or
                // truncated DSN body must never be treated as a human
                // reply. Suppression itself still requires a cleanly
                // parsed, permanent, matched Action below (ingestBounce).
                if (parsed.isDeliveryStatusNotification) {
                  dsn = parsed.deliveryStatusText ? parseDeliveryStatus(parsed.deliveryStatusText) : { action: null, statusCode: null, permanent: null, claimedRecipient: null };
                }
              } catch (parseErr) {
                console.error(`[receiveSince] MIME parse failed for UID ${uid}:`, parseErr);
                // Fallback: use raw source truncated
                bodyText = rawSource.slice(0, 20_000);
              }
            }

            messages.push({
              rfcMessageId: env.messageId ?? `${uid}@${mailbox.id}`,
              fromAddress: env.from?.[0]?.address ?? "unknown",
              toAddresses: (env.to ?? []).map((a: { address?: string }) => a.address ?? "").filter(Boolean),
              ccAddresses: (env.cc ?? []).map((a: { address?: string }) => a.address ?? "").filter(Boolean),
              subject: env.subject ?? "",
              bodyText: bodyText.slice(0, 20_000),
              inReplyTo: env.inReplyTo ?? null,
              references: Array.isArray(env.references) ? env.references : [],
              date: env.date ? new Date(env.date).toISOString() : new Date().toISOString(),
              dsn,
              attachments,
            });
            lastProcessedUid = uid;
          }
          const nextCursor = `${currentValidity ?? storedValidity ?? ""}:${lastProcessedUid}`;
          return { messages, nextCursor, backlogRemaining };
        } finally {
          lock.release();
        }
      } finally {
        await client.logout().catch(() => undefined);
      }
    },
  };
}

// ── OAuth (Gmail / Microsoft) ─────────────────────────────────
function oauthAdapter(mailbox: EmailMailbox, secrets: MailboxSecrets, provider: "gmail" | "microsoft"): EmailAdapter {
  const isGoogle = provider === "gmail";
  const tokenUrl = isGoogle
    ? "https://oauth2.googleapis.com/token"
    : "https://login.microsoftonline.com/common/oauth2/v2.0/token";
  const apiBase = isGoogle ? "https://gmail.googleapis.com/gmail/v1" : "https://graph.microsoft.com/v1.0";

  async function accessToken(): Promise<string> {
    if (secrets.oauth_access_token && secrets.oauth_expires_at && secrets.oauth_expires_at > new Date().toISOString()) {
      return secrets.oauth_access_token;
    }
    if (!secrets.oauth_refresh_token) throw new Error("No refresh token stored — reconnect the mailbox.");
    const c = mailbox.providerConfig as Record<string, unknown>;
    const clientId = String(c.oauth_client_id ?? process.env[isGoogle ? "GOOGLE_CLIENT_ID" : "MICROSOFT_CLIENT_ID"] ?? "");
    const clientSecret = String(c.oauth_client_secret ?? process.env[isGoogle ? "GOOGLE_CLIENT_SECRET" : "MICROSOFT_CLIENT_SECRET"] ?? "");
    const res = await fetch(tokenUrl, {
      method: "POST",
      headers: { "content-type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({
        grant_type: "refresh_token", refresh_token: secrets.oauth_refresh_token,
        client_id: clientId, client_secret: clientSecret,
      }),
    });
    if (!res.ok) {
      const body = await res.text().catch(() => "");
      throw new Error(`Token refresh failed (HTTP ${res.status}) — reconnect the mailbox.`);
    }
    const json = await res.json();
    // Persist rotated tokens via the caller-provided hook.
    await onTokenRotated(mailbox.id, {
      oauth_access_token: json.access_token,
      oauth_expires_at: new Date(Date.now() + (json.expires_in ?? 3600) * 1000 - 60_000).toISOString(),
      ...(json.refresh_token ? { oauth_refresh_token: json.refresh_token } : {}),
    });
    return json.access_token as string;
  }

  return {
    capabilities: { send: true, receive: false, test: true, trackDelivery: true, trackOpens: false, inboundWebhooks: true, oauth: true },
    async send(mail) {
      const token = await accessToken();
      if (isGoogle) {
        const raw = Buffer.from(
          `To: ${mail.to}\r\nFrom: ${mailbox.emailAddress}\r\nSubject: ${mail.subject}\r\n` +
          (mail.cc?.length ? `Cc: ${mail.cc.join(", ")}\r\n` : "") +
          (mail.bcc?.length ? `Bcc: ${mail.bcc.join(", ")}\r\n` : "") +
          (mail.replyTo ? `Reply-To: ${mail.replyTo}\r\n` : "") +
          Object.entries(mail.headers ?? {}).map(([k, v]) => `${k}: ${v}\r\n`).join("") +
          `\r\n${mail.text}`,
        ).toString("base64url");
        const res = await fetch(`${apiBase}/users/me/messages/send`, {
          method: "POST",
          headers: { authorization: `Bearer ${token}`, "content-type": "application/json" },
          body: JSON.stringify({ raw }),
        });
        if (!res.ok) throw new Error(`Gmail send failed (HTTP ${res.status})`);
        const json = await res.json();
        return { providerMessageId: json.id as string };
      }
      const res = await fetch(`${apiBase}/me/sendMail`, {
        method: "POST",
        headers: { authorization: `Bearer ${token}`, "content-type": "application/json" },
        body: JSON.stringify({
          message: {
            subject: mail.subject,
            body: { contentType: mail.html ? "HTML" : "Text", content: mail.html ?? mail.text },
            toRecipients: [{ emailAddress: { address: mail.to } }],
            ...(mail.cc?.length ? { ccRecipients: mail.cc.map((a) => ({ emailAddress: { address: a } })) } : {}),
            ...(mail.bcc?.length ? { bccRecipients: mail.bcc.map((a) => ({ emailAddress: { address: a } })) } : {}),
            ...(mail.replyTo ? { replyTo: [{ emailAddress: { address: mail.replyTo } }] } : {}),
            internetMessageHeaders: Object.entries(mail.headers ?? {}).map(([name, value]) => ({ name, value })),
          },
          saveToSentItems: true,
        }),
      });
      if (!res.ok) throw new Error(`Microsoft send failed (HTTP ${res.status})`);
      return { providerMessageId: `graph-${Date.now()}` };
    },
    async test() {
      const token = await accessToken();
      const res = await fetch(isGoogle ? `${apiBase}/users/me/profile` : `${apiBase}/me`, {
        headers: { authorization: `Bearer ${token}` },
      });
      if (!res.ok) throw new Error(`Profile check failed (HTTP ${res.status})`);
    },
  };
}

/** Hook set by the repository layer to persist rotated OAuth tokens. */
let onTokenRotated: (mailboxId: string, tokens: Record<string, unknown>) => Promise<void> = async () => undefined;
export function setTokenRotationHook(hook: typeof onTokenRotated) {
  onTokenRotated = hook;
}

// ── Email API providers ───────────────────────────────────────
function resendAdapter(mailbox: EmailMailbox, secrets: MailboxSecrets): EmailAdapter {
  return {
    capabilities: { ...SEND_ONLY, trackDelivery: true, trackOpens: true, inboundWebhooks: true },
    async send(mail) {
      const res = await fetch("https://api.resend.com/emails", {
        method: "POST",
        headers: { authorization: `Bearer ${secrets.api_key ?? ""}`, "content-type": "application/json" },
        body: JSON.stringify({
          from: `${mailbox.name} <${mailbox.emailAddress}>`, to: [mail.to],
          ...(mail.cc?.length ? { cc: mail.cc } : {}), ...(mail.bcc?.length ? { bcc: mail.bcc } : {}),
          subject: mail.subject, text: mail.text, html: mail.html, reply_to: mail.replyTo, headers: mail.headers,
        }),
      });
      if (!res.ok) throw new Error(`Resend send failed (HTTP ${res.status})`);
      const json = await res.json();
      return { providerMessageId: json.id as string };
    },
    async test() {
      const res = await fetch("https://api.resend.com/api-keys", { headers: { authorization: `Bearer ${secrets.api_key ?? ""}` } });
      if (!res.ok) throw new Error(`Resend API key invalid (HTTP ${res.status})`);
    },
  };
}

function sendgridAdapter(mailbox: EmailMailbox, secrets: MailboxSecrets): EmailAdapter {
  return {
    capabilities: { ...SEND_ONLY, trackDelivery: true, trackOpens: true, inboundWebhooks: true },
    async send(mail) {
      const res = await fetch("https://api.sendgrid.com/v3/mail/send", {
        method: "POST",
        headers: { authorization: `Bearer ${secrets.api_key ?? ""}`, "content-type": "application/json" },
        body: JSON.stringify({
          personalizations: [{
            to: [{ email: mail.to }],
            ...(mail.cc?.length ? { cc: mail.cc.map((email) => ({ email })) } : {}),
            ...(mail.bcc?.length ? { bcc: mail.bcc.map((email) => ({ email })) } : {}),
            headers: mail.headers,
          }],
          from: { email: mailbox.emailAddress, name: mailbox.name },
          subject: mail.subject,
          content: [{ type: mail.html ? "text/html" : "text/plain", value: mail.html ?? mail.text }],
          ...(mail.replyTo ? { reply_to: { email: mail.replyTo } } : {}),
        }),
      });
      if (!res.ok) throw new Error(`SendGrid send failed (HTTP ${res.status})`);
      return { providerMessageId: res.headers.get("x-message-id") ?? "" };
    },
    async test() {
      const res = await fetch("https://api.sendgrid.com/v3/scopes", { headers: { authorization: `Bearer ${secrets.api_key ?? ""}` } });
      if (!res.ok) throw new Error(`SendGrid API key invalid (HTTP ${res.status})`);
    },
  };
}

function mailgunAdapter(mailbox: EmailMailbox, secrets: MailboxSecrets): EmailAdapter {
  const domain = cfg(mailbox, "sending_domain", mailbox.emailAddress.split("@")[1]);
  return {
    capabilities: { ...SEND_ONLY, trackDelivery: true, trackOpens: false, inboundWebhooks: true },
    async send(mail) {
      const body = new URLSearchParams({
        from: `${mailbox.name} <${mailbox.emailAddress}>`, to: mail.to,
        subject: mail.subject, text: mail.text,
        ...(mail.html ? { html: mail.html } : {}),
        ...(mail.cc?.length ? { cc: mail.cc.join(",") } : {}),
        ...(mail.bcc?.length ? { bcc: mail.bcc.join(",") } : {}),
        ...Object.fromEntries(Object.entries(mail.headers ?? {}).map(([k, v]) => [`h:${k}`, v])),
      });
      const res = await fetch(`https://api.mailgun.net/v3/${domain}/messages`, {
        method: "POST",
        headers: {
          authorization: `Basic ${Buffer.from(`api:${secrets.api_key ?? ""}`).toString("base64")}`,
          "content-type": "application/x-www-form-urlencoded",
        },
        body,
      });
      if (!res.ok) throw new Error(`Mailgun send failed (HTTP ${res.status})`);
      const json = await res.json();
      return { providerMessageId: json.id as string };
    },
    async test() {
      const res = await fetch(`https://api.mailgun.net/v3/${domain}/events?limit=1`, {
        headers: { authorization: `Basic ${Buffer.from(`api:${secrets.api_key ?? ""}`).toString("base64")}` },
      });
      if (!res.ok) throw new Error(`Mailgun key/domain invalid (HTTP ${res.status})`);
    },
  };
}

/** SES sends through its official SMTP interface; SNS webhooks feed events. */
function sesAdapter(mailbox: EmailMailbox, secrets: MailboxSecrets): EmailAdapter {
  const region = cfg(mailbox, "region", "eu-central-1");
  const config: Record<string, unknown> = {
    ...mailbox.providerConfig,
    smtp_host: `email-smtp.${region}.amazonaws.com`,
    smtp_port: 587,
    smtp_security: "starttls",
    smtp_user: secrets.ses_access_key_id ?? cfg(mailbox, "smtp_user", ""),
  };
  const mbox: EmailMailbox = {
    ...mailbox, providerConfig: config,
    emailAddress: mailbox.emailAddress,
  };
  return {
    ...smtpAdapter(mbox, { smtp_password: secrets.ses_secret_access_key ?? "" }),
    capabilities: { ...SEND_ONLY, receive: false, trackDelivery: true, inboundWebhooks: true },
  };
}

export const PROVIDER_CAPABILITIES: Record<EmailMailbox["provider"], AdapterCapabilities> = {
  smtp: { send: true, receive: true, test: true, trackDelivery: true, trackOpens: false, inboundWebhooks: false, oauth: false },
  gmail: { ...SEND_ONLY, trackDelivery: true, inboundWebhooks: true, oauth: true },
  microsoft: { ...SEND_ONLY, trackDelivery: true, inboundWebhooks: true, oauth: true },
  resend: { ...SEND_ONLY, trackDelivery: true, trackOpens: true, inboundWebhooks: true },
  sendgrid: { ...SEND_ONLY, trackDelivery: true, trackOpens: true, inboundWebhooks: true },
  mailgun: { ...SEND_ONLY, trackDelivery: true, inboundWebhooks: true },
  ses: { ...SEND_ONLY, trackDelivery: true, inboundWebhooks: true },
};

export function getAdapter(mailbox: EmailMailbox, secrets: MailboxSecrets): EmailAdapter {
  switch (mailbox.provider) {
    case "smtp": return smtpAdapter(mailbox, secrets);
    case "gmail": return oauthAdapter(mailbox, secrets, "gmail");
    case "microsoft": return oauthAdapter(mailbox, secrets, "microsoft");
    case "resend": return resendAdapter(mailbox, secrets);
    case "sendgrid": return sendgridAdapter(mailbox, secrets);
    case "mailgun": return mailgunAdapter(mailbox, secrets);
    case "ses": return sesAdapter(mailbox, secrets);
  }
}
