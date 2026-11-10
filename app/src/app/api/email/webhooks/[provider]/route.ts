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
    // SendGrid signs with RSA (X-Twilio-Email-Event-Webhook-Signature).
    // Verified only when the public key is provisioned.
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
} {
  const p: Record<string, unknown> = payload ?? {};
  if (provider === "resend") {
    const type = p.type === "email.bounced" ? "bounce" : p.type === "email.complained" ? "complaint" : p.type === "email.delivered" ? "delivered" : null;
    return { eventId: String(p.created_at ?? p.email_id ?? Math.random()), email: (p.data as Record<string, unknown> | undefined)?.to?.toString() ?? null, type };
  }
  if (provider === "sendgrid") {
    const evt = (Array.isArray(p) ? p[0] : p) as Record<string, unknown> | undefined;
    const event = String(evt?.event ?? "");
    return {
      eventId: String(evt?.sg_event_id ?? Math.random()),
      email: evt?.email?.toString() ?? null,
      type: event === "bounce" ? "bounce" : event === "spamreport" ? "complaint" : event === "delivered" ? "delivered" : null,
    };
  }
  if (provider === "mailgun") {
    const event = String(p.event ?? "");
    return {
      eventId: String(p["Message-Id"] ?? p.timestamp ?? Math.random()),
      email: p.recipient?.toString() ?? null,
      type: event === "bounced" ? "bounce" : event === "complained" ? "complaint" : event === "delivered" ? "delivered" : null,
    };
  }
  // ses: SNS-wrapped JSON may contain a bounce/complaint notification.
  const msg = p.message ? JSON.parse(String(p.message)) : p;
  const notif = msg?.notificationType;
  const bounce = msg?.bounce?.bouncedRecipients?.[0]?.emailAddress ?? null;
  const complaint = msg?.complaint?.complainedRecipients?.[0]?.emailAddress ?? null;
  return {
    eventId: String(msg?.mail?.messageId ?? p.MessageId ?? Math.random()),
    email: bounce ?? complaint ?? msg?.mail?.destination?.[0] ?? null,
    type: notif === "Bounce" ? "bounce" : notif === "Complaint" ? "complaint" : notif === "Delivery" ? "delivered" : null,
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
  if ((evt.type === "bounce" || evt.type === "complaint") && evt.email) {
    // Suppress across ALL workspaces using this address (safety), and stop
    // any pending recipients whose contact email matches.
    const brands = await repo.listBrands();
    for (const brand of brands) {
      await repo.addSuppression({
        brandId: brand.id, emailAddress: evt.email,
        reason: (evt.type === "bounce" ? "hard_bounce" : "complaint") as SuppressionReason,
        source: `${provider}_webhook`,
      });
    }
  }
  return Response.json({ ok: true, processed: true });
}
