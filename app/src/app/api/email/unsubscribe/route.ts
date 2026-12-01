import { getRepository } from "@/server/db";
import { verifyUnsubscribe } from "@/server/email/send";

export const dynamic = "force-dynamic";

async function processUnsubscribe(url: URL): Promise<{ status: number; message: string }> {
  const r = url.searchParams.get("r") ?? "";
  const t = url.searchParams.get("t") ?? "";
  const sig = url.searchParams.get("s") ?? "";
  if (!r || !t || !verifyUnsubscribe(r, t, sig)) {
    return { status: 400, message: "Invalid or expired unsubscribe link." };
  }
  const repo = getRepository();
  const recipient = await repo.getRecipientByToken(t);
  if (!recipient || recipient.id !== r) {
    return { status: 404, message: "Recipient not found." };
  }
  const campaign = await repo.getCampaign(recipient.campaignId);
  const email = await repo.getContactEmail(recipient.contactId);
  if (email && campaign) {
    await repo.addSuppression({
      brandId: campaign.brandId, emailAddress: email, reason: "unsubscribe", source: "unsubscribe_link",
    });
  }
  await repo.updateRecipient(r, { status: "unsubscribed", nextSendAt: null, lastEventAt: new Date().toISOString() });
  return { status: 200, message: "You have been unsubscribed. You will not receive further emails from this campaign." };
}

/** One-click unsubscribe — HMAC-signed link, no login required. A human
 *  landing here from the email body gets a page; see POST for the mail
 *  client's own automated hit on the same URL. */
export async function GET(req: Request) {
  const { status, message } = await processUnsubscribe(new URL(req.url));
  return new Response(page(message), { status, headers: { "content-type": "text/html" } });
}

/** RFC 8058 one-click unsubscribe: Gmail/Outlook/Yahoo POST here directly
 *  when someone taps the inbox's own "Unsubscribe" button (see the
 *  List-Unsubscribe-Post header in send.ts) - no page render, must
 *  succeed from the POST alone, so this returns no body. */
export async function POST(req: Request) {
  const { status } = await processUnsubscribe(new URL(req.url));
  return new Response(null, { status: status === 200 ? 200 : status });
}

function page(message: string): string {
  return `<!doctype html><html><head><meta charset="utf-8"><title>Unsubscribe</title>
<style>body{font-family:system-ui,sans-serif;background:#f8f9fb;display:flex;min-height:100vh;align-items:center;justify-content:center;margin:0}
.card{background:#fff;border:1px solid #e5e7eb;border-radius:12px;padding:32px;max-width:420px;text-align:center}
h1{font-size:18px;margin:0 0 8px}p{color:#6b7280;font-size:14px;margin:0}</style></head>
<body><div class="card"><h1>AI Sales</h1><p>${message}</p></div></body></html>`;
}
