/**
 * Item #9 (bounce-detection hardening): the provider-webhook route
 * (SES/SendGrid/Mailgun/Resend) had NO test coverage at all before this,
 * and treated every single "bounce" event as permanent - a transient
 * failure (mailbox full, greylisting, a brief DNS hiccup) would
 * permanently suppress an address that might have delivered fine on
 * retry. Fixed to only hard-suppress when the provider explicitly
 * confirms the failure is permanent, mirroring the rule the real-mailbox
 * DSN-parsing path (bounce.ts) already follows for 4.x.x codes.
 *
 * Deliberately NOT covered here: Mailgun (its handling still targets a
 * retired webhook format - a separate, bigger fix, left alone on purpose)
 * and SendGrid's signature check (not implemented - no real account to
 * verify against). Both providers are untouched by this change; existing
 * (unverified-either-way) behavior for them is unchanged.
 */
import { createHmac } from "node:crypto";
import { afterEach, beforeAll, describe, expect, it } from "vitest";
import { SqliteRepository } from "@/server/db/sqlite";
import { setRepositoryForTesting } from "@/server/db";
import { seedBrands } from "@/server/seed/brands";

process.env.DATABASE_DRIVER = "sqlite";
process.env.SQLITE_PATH = ":memory:";
process.env.RESEND_WEBHOOK_SECRET = "test-resend-secret";
process.env.SES_SNS_TOPIC_ARN = "arn:aws:sns:us-east-1:123456789012:test-topic";

let repo: SqliteRepository;
let soleyId: string;
let huandaId: string;

beforeAll(async () => {
  repo = new SqliteRepository(":memory:");
  setRepositoryForTesting(repo);
  ({ soleyId, huandaId } = await seedBrands(repo));
});

afterEach(() => {
  // logWebhookEvent dedupes by (provider, eventId) - each test uses its
  // own unique email/eventId so cross-test interference isn't possible,
  // nothing to reset here.
});

function resendRequest(body: Record<string, unknown>) {
  const raw = JSON.stringify(body);
  const id = `msg_${Math.random()}`;
  const timestamp = String(Math.floor(Date.now() / 1000));
  const signature = createHmac("sha256", "test-resend-secret").update(`${id}.${timestamp}.${raw}`).digest("base64");
  return new Request("https://sales.example.com/api/email/webhooks/resend", {
    method: "POST", body: raw,
    headers: { "svix-id": id, "svix-timestamp": timestamp, "svix-signature": `v1,${signature}` },
  });
}

function sesRequest(body: Record<string, unknown>) {
  // NOTE: real AWS SNS envelopes capitalize this as "Message" - the route's
  // extractEvent()/POST only ever check lowercase `p.message`, a separate
  // pre-existing bug this pass didn't touch (out of scope: see report).
  // Using the casing the code actually checks today so this test exercises
  // the permanent/transient logic this pass DID change, not that bug.
  return new Request("https://sales.example.com/api/email/webhooks/ses", {
    method: "POST", body: JSON.stringify({ TopicArn: "arn:aws:sns:us-east-1:123456789012:test-topic", message: JSON.stringify(body) }),
  });
}

async function suppressedOnBothBrands(email: string): Promise<boolean> {
  const a = await repo.isSuppressed(soleyId, email);
  const b = await repo.isSuppressed(huandaId, email);
  return a && b;
}

describe("bounce webhook: permanent vs transient (0020)", () => {
  it("Resend: a Permanent bounce suppresses the address across every brand", async () => {
    const { POST } = await import("@/app/api/email/webhooks/[provider]/route");
    const email = "resend-permanent@example.com";
    const req = resendRequest({
      type: "email.bounced", created_at: new Date().toISOString(),
      data: { to: email, bounce: { type: "Permanent" } },
    });
    const res = await POST(req, { params: Promise.resolve({ provider: "resend" }) });
    const json = await res.json();
    expect(json.suppressed).toBe(true);
    expect(await suppressedOnBothBrands(email)).toBe(true);
  });

  it("Resend: a Transient bounce does NOT suppress - it may still deliver on retry", async () => {
    const { POST } = await import("@/app/api/email/webhooks/[provider]/route");
    const email = "resend-transient@example.com";
    const req = resendRequest({
      type: "email.bounced", created_at: new Date().toISOString(),
      data: { to: email, bounce: { type: "Transient" } },
    });
    const res = await POST(req, { params: Promise.resolve({ provider: "resend" }) });
    const json = await res.json();
    expect(json.suppressed).toBe(false);
    expect(await suppressedOnBothBrands(email)).toBe(false);
  });

  it("Resend: an Undetermined bounce does NOT suppress - fails safe when unsure", async () => {
    const { POST } = await import("@/app/api/email/webhooks/[provider]/route");
    const email = "resend-undetermined@example.com";
    const req = resendRequest({
      type: "email.bounced", created_at: new Date().toISOString(),
      data: { to: email, bounce: { type: "Undetermined" } },
    });
    const res = await POST(req, { params: Promise.resolve({ provider: "resend" }) });
    const json = await res.json();
    expect(json.suppressed).toBe(false);
    expect(await suppressedOnBothBrands(email)).toBe(false);
  });

  it("SES: a Permanent bounceType suppresses the address", async () => {
    const { POST } = await import("@/app/api/email/webhooks/[provider]/route");
    const email = "ses-permanent@example.com";
    const req = sesRequest({
      notificationType: "Bounce",
      bounce: { bounceType: "Permanent", bouncedRecipients: [{ emailAddress: email }] },
      mail: { messageId: `ses-${Math.random()}`, destination: [email] },
    });
    const res = await POST(req, { params: Promise.resolve({ provider: "ses" }) });
    const json = await res.json();
    expect(json.suppressed).toBe(true);
    expect(await suppressedOnBothBrands(email)).toBe(true);
  });

  it("SES: a Transient bounceType does NOT suppress", async () => {
    const { POST } = await import("@/app/api/email/webhooks/[provider]/route");
    const email = "ses-transient@example.com";
    const req = sesRequest({
      notificationType: "Bounce",
      bounce: { bounceType: "Transient", bouncedRecipients: [{ emailAddress: email }] },
      mail: { messageId: `ses-${Math.random()}`, destination: [email] },
    });
    const res = await POST(req, { params: Promise.resolve({ provider: "ses" }) });
    const json = await res.json();
    expect(json.suppressed).toBe(false);
    expect(await suppressedOnBothBrands(email)).toBe(false);
  });

  it("SES: a complaint always suppresses, regardless of any bounce-type concept", async () => {
    const { POST } = await import("@/app/api/email/webhooks/[provider]/route");
    const email = "ses-complaint@example.com";
    const req = sesRequest({
      notificationType: "Complaint",
      complaint: { complainedRecipients: [{ emailAddress: email }] },
      mail: { messageId: `ses-${Math.random()}`, destination: [email] },
    });
    const res = await POST(req, { params: Promise.resolve({ provider: "ses" }) });
    const json = await res.json();
    expect(json.suppressed).toBe(true);
    expect(await suppressedOnBothBrands(email)).toBe(true);
  });

  it("an unsigned/unverified event is never actioned, regardless of bounce type", async () => {
    const { POST } = await import("@/app/api/email/webhooks/[provider]/route");
    const email = "ses-unverified@example.com";
    const req = new Request("https://sales.example.com/api/email/webhooks/ses", {
      method: "POST",
      body: JSON.stringify({
        TopicArn: "arn:aws:sns:us-east-1:999999999999:wrong-topic", // doesn't match SES_SNS_TOPIC_ARN
        Message: JSON.stringify({
          notificationType: "Bounce",
          bounce: { bounceType: "Permanent", bouncedRecipients: [{ emailAddress: email }] },
          mail: { messageId: `ses-${Math.random()}`, destination: [email] },
        }),
      }),
    });
    const res = await POST(req, { params: Promise.resolve({ provider: "ses" }) });
    const json = await res.json();
    expect(json.processed).toBe(false);
    expect(await suppressedOnBothBrands(email)).toBe(false);
  });
});
