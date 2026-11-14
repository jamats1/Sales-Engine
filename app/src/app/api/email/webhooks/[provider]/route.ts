import { createHmac, timingSafeEqual } from "node:crypto";
import { getRepository } from "@/server/db";
import type { SuppressionReason } from "@/server/email/types";

export const dynamic = "force-dynamic";

/**
 * Provider webhook ingress (bounce / complaint / delivery events).
 * Signature verification is enforced whenever a verification secret/key is
 * configured; otherwise the event is stored UNPROCESSED for later review —
 * unsigned events never mutate suppression state.
 */
type Provider = "resend" | "sendgrid" | "mailgun" | "ses";

async function verified(provider: Provider, req: Request, raw: string): Promise<boolean> {
  if (provider === "resend") {
    const secret = process.env.RESEND_WEBHOOK_SECRET;
    if (!secret) return false;
    const id = req.headers.get("svix-id") ?? "";
    const timestamp = req.headers.get("svix-timestamp") ?? "";
    const signature = req.headers.get("svix-signature") ?? "";
    const expected = createHmac("sha256", secret).update(`${id}.${timestamp}.${raw}`).digest("base64");
    const got = signature.replace(/^v1,/, "").trim();
    return timingSafeEqual(Buffer.from(expected), Buffer.from(got));
  }
  if (provider === "mailgun") {
    const key = process.env.MAILGUN_WEBHOOK_SIGNING_KEY;
    if (!key) return false;
    const body = new URLSearchParams(raw);
    const token = body.get("token") ?? "";
    const timestamp = body.get("timestamp") ?? "";
    const signature = body.get("signature") ?? "";
    const expected = createHmac("sha256", key).update(timestamp + token).digest("hex");
    const a = Buffer.from(expected, "hex");
    const b = Buffer.from(signature, "hex");
    return a.length === b.length && timingSafeEqual(a, b);
  }
  if (provider === "sendgrid") {
    // SendGrid signs with ECDSA, not RSA (X-Twilio-Email-Event-Webhook-
    // Signature/-Timestamp headers, over timestamp+rawBody) - verified only
    // when the public key is provisioned. Not implemented yet: finishing
    // this needs a real SendGrid account's verification key to test
    // against, which isn't available here.
    return false; // stored unprocessed until SENDGRID_WEBHOOK_PUBLIC_KEY support is enabled
  }
  // ses (SNS): accept only when the topic ARN allowlist matches.
  const topicArn = process.env.SES_SNS_TOPIC_ARN;
  if (!topicArn) return false;
  try {
    const json = JSON.parse(raw);
    return json.TopicArn === topicArn;
  } catch {
    return false;
  }
}

function extractEvent(provider: Provider, payload: Record<string, unknown>): {
  eventId: string;
  email: string | null;
  type: "bounce" | "complaint" | "delivered" | null;
  /** Only true when the provider explicitly confirms a permanent/hard
   *  failure. Anything else (missing, "transient"/"temporary", unrecognized)
   *  is false - this module errs toward NOT suppressing when unsure, the
   *  same fail-safe direction the DSN-parsing path (bounce.ts) already
   *  takes for 4.x.x codes. Irrelevant for "complaint"/"delivered". */
  permanent: boolean;
} {
  const p: Record<string, unknown> = payload ?? {};
  if (provider === "resend") {
    const type = p.type === "email.bounced" ? "bounce" : p.type === "email.complained" ? "complaint" : p.type === "email.delivered" ? "delivered" : null;
    const data = p.data as Record<string, unknown> | undefined;
    const bounceType = String((data?.bounce as Record<string, unknown> | undefined)?.type ?? "").toLowerCase();
    return {
      eventId: String(p.created_at ?? p.email_id ?? Math.random()),
      email: data?.to?.toString() ?? null,
      type,
      permanent: bounceType === "permanent",
    };
  }
  if (provider === "sendgrid") {
    const evt = (Array.isArray(p) ? p[0] : p) as Record<string, unknown> | undefined;
    const event = String(evt?.event ?? "");
    // SendGrid's own event names already carry the permanent/temporary
    // distinction: "bounce" is the receiving server permanently denying the
    // message (SendGrid suppresses it going forward); "blocked" is a
    // temporary denial that may succeed on retry. "blocked" deliberately
    // isn't mapped to type "bounce" here, so it's a no-op below - never
    // treated as either kind of failure requiring action, same as before.
    return {
      eventId: String(evt?.sg_event_id ?? Math.random()),
      email: evt?.email?.toString() ?? null,
      type: event === "bounce" ? "bounce" : event === "spamreport" ? "complaint" : event === "delivered" ? "delivered" : null,
      permanent: event === "bounce",
    };
  }
  if (provider === "mailgun") {
    // NOTE: this still targets Mailgun's legacy (pre-2017) form-encoded
    // webhook format ("bounced"/"complained" as top-level fields), which is
    // also what `verified()` below parses the raw body as. Mailgun's current
    // webhook format wraps everything in a top-level `signature` + nested
    // `event-data` object instead, with the event itself always named
    // "failed" plus a severity field ("permanent"/"temporary") - a real
    // mismatch, not just a soft/hard classification gap, and a bigger
    // rewrite than this pass covers. permanent:true here preserves exactly
    // today's existing behavior (unconditional hard_bounce) rather than
    // changing anything for a path that's unverified against the format
    // Mailgun actually sends. Flagged for its own dedicated fix if/when
    // Mailgun is actually adopted as a provider.
    const event = String(p.event ?? "");
    return {
      eventId: String(p["Message-Id"] ?? p.timestamp ?? Math.random()),
      email: p.recipient?.toString() ?? null,
      type: event === "bounced" ? "bounce" : event === "complained" ? "complaint" : event === "delivered" ? "delivered" : null,
      permanent: true,
    };
  }
  // ses: SNS-wrapped JSON may contain a bounce/complaint notification.
  const msg = p.message ? JSON.parse(String(p.message)) : p;
  const notif = msg?.notificationType;
  const bounce = msg?.bounce?.bouncedRecipients?.[0]?.emailAddress ?? null;
  const complaint = msg?.complaint?.complainedRecipients?.[0]?.emailAddress ?? null;
  const bounceType = String(msg?.bounce?.bounceType ?? "").toLowerCase();
  return {
    eventId: String(msg?.mail?.messageId ?? p.MessageId ?? Math.random()),
    email: bounce ?? complaint ?? msg?.mail?.destination?.[0] ?? null,
    type: notif === "Bounce" ? "bounce" : notif === "Complaint" ? "complaint" : notif === "Delivery" ? "delivered" : null,
    permanent: bounceType === "permanent",
  };
}

export async function POST(req: Request, { params }: { params: Promise<{ provider: string }> }) {
  const { provider } = await params;
  if (!["resend", "sendgrid", "mailgun", "ses"].includes(provider)) {
    return Response.json({ error: "unknown provider" }, { status: 404 });
  }
  const raw = await req.text();
  const repo = getRepository();
  const isVerified = await verified(provider as Provider, req, raw);

  let payload: Record<string, unknown>;
  try {
    payload = provider === "mailgun" ? Object.fromEntries(new URLSearchParams(raw)) : JSON.parse(raw);
  } catch {
    return Response.json({ error: "invalid payload" }, { status: 400 });
  }

  const evt = extractEvent(provider as Provider, payload);
  const state = await repo.logWebhookEvent(provider, evt.eventId, { ...payload, _verified: isVerified }, null);
  if (state === "duplicate") return Response.json({ ok: true, duplicate: true });

  if (!isVerified) {
    return Response.json({ ok: true, processed: false, reason: "signature verification not configured or failed — stored for review" });
  }
  // A complaint always suppresses - there's no "soft complaint" concept.
  // A bounce only suppresses when the provider confirms it's permanent;
  // a transient/temporary bounce (mailbox full, greylisting, a brief DNS
  // failure) must not permanently block an address that could still
  // deliver on retry - the same rule the DSN-parsing path already follows
  // for 4.x.x codes (see bounce.ts). The event itself is always logged via
  // logWebhookEvent above regardless, so a non-actioned soft bounce isn't
  // lost - it's just not acted on.
  const shouldSuppress = evt.email && (evt.type === "complaint" || (evt.type === "bounce" && evt.permanent));
  if (shouldSuppress) {
    // Suppress across ALL workspaces using this address (safety), and stop
    // any pending recipients whose contact email matches.
    const brands = await repo.listBrands();
    for (const brand of brands) {
      await repo.addSuppression({
        brandId: brand.id, emailAddress: evt.email!,
        reason: (evt.type === "bounce" ? "hard_bounce" : "complaint") as SuppressionReason,
        source: `${provider}_webhook`,
      });
    }
  }
  return Response.json({ ok: true, processed: true, suppressed: !!shouldSuppress });
}
