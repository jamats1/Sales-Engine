import { getRepository } from "@/server/db";
import { verifyUnsubscribe } from "@/server/email/send";

export const dynamic = "force-dynamic";

/** One-click unsubscribe — HMAC-signed link, no login required. */
export async function GET(req: Request) {
  const url = new URL(req.url);
  const r = url.searchParams.get("r") ?? "";
  const t = url.searchParams.get("t") ?? "";
  const sig = url.searchParams.get("s") ?? "";
  if (!r || !t || !verifyUnsubscribe(r, t, sig)) {
    return new Response(page("Invalid or expired unsubscribe link."), { status: 400, headers: { "content-type": "text/html" } });
  }
  const repo = getRepository();
  const recipient = await repo.getRecipientByToken(t);
  if (!recipient || recipient.id !== r) {
    return new Response(page("Recipient not found."), { status: 404, headers: { "content-type": "text/html" } });
  }
  const campaign = await repo.getCampaign(recipient.campaignId);
  const email = await repo.getContactEmail(recipient.contactId);
  if (email && campaign) {
    await repo.addSuppression({
      brandId: campaign.brandId, emailAddress: email, reason: "unsubscribe", source: "unsubscribe_link",
    });
  }
  await repo.updateRecipient(r, { status: "unsubscribed", nextSendAt: null, lastEventAt: new Date().toISOString() });
  return new Response(
    page("You have been unsubscribed. You will not receive further emails from this campaign."),
    { headers: { "content-type": "text/html" } },
  );
}

function page(message: string): string {
  return `<!doctype html><html><head><meta charset="utf-8"><title>Unsubscribe</title>
<style>body{font-family:system-ui,sans-serif;background:#f8f9fb;display:flex;min-height:100vh;align-items:center;justify-content:center;margin:0}
.card{background:#fff;border:1px solid #e5e7eb;border-radius:12px;padding:32px;max-width:420px;text-align:center}
h1{font-size:18px;margin:0 0 8px}p{color:#6b7280;font-size:14px;margin:0}</style></head>
<body><div class="card"><h1>AI Sales</h1><p>${message}</p></div></body></html>`;
}
