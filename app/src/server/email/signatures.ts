/**
 * Outbound email signatures (Phase 4/5 of the signature-integration task).
 *
 * Signature selection is keyed by the SENDING MAILBOX's address, never by
 * the logged-in user — a shared/admin account must still send Jama's
 * signature through Soley's mailbox and Amber's through Huanda's.
 *
 * Signatures are composed into the outbound MIME message at send time only.
 * They are never written into `email_messages.body_text` or any other
 * stored/editable field, so a retry, a reopened draft, or a workspace
 * switch cannot duplicate a signature or attach the wrong one — there is
 * nothing to duplicate because it is recomputed fresh on every send from
 * the mailbox identity, not carried in persisted text.
 */

export interface EmailSignature {
  /** The exact uploaded signature HTML (verbatim, except the one address
   * correction explicitly requested for Jama's). Not redesigned. */
  html: string;
  /** Plain-text rendition for the multipart/alternative text/plain part.
   * Built from the same authoritative contact fields as the HTML, not by
   * stripping the HTML — table-stripping is lossy and was not asked for. */
  textLines: string[];
}

const JAMA_SIGNATURE: EmailSignature = {
  html:
    '<table role="presentation" cellspacing="0" cellpadding="0" border="0"><tr><td width="600"><table role="presentation" cellspacing="0" cellpadding="0" border="0"><tr><td width="600" style="background-color:#ffffff; vertical-align: middle; padding-left:16px; padding-right:16px;" bgcolor="#ffffff" ><table role="presentation" width="100%" border="0" cellpadding="0" cellspacing="0"><tr ><td aria-hidden="true"><div style="line-height:16px; height:16px; font-size:16px">&#8202;</div></td></tr><tr><td style="vertical-align: middle;" ><table role="presentation" cellspacing="0" cellpadding="0" border="0"><tr><td align="center" style="border-radius:12px; padding-left:16px; padding-right:16px;" ><table role="presentation" width="100%" border="0" cellpadding="0" cellspacing="0"><tr ><td aria-hidden="true"><div style="line-height:16px; height:16px; font-size:16px">&#8202;</div></td></tr><tr><td width="136" align="center"><img src="https://img.markastorage.com/zi738ft4vo/286731a6d5727d99ad362059bd0ab8.png" width="136" border="0" style="min-width:136px; width:136px; border-radius:16px; height: auto; display: block;"></td></tr><tr><td aria-hidden="true"><div style="line-height:16px; height:16px; font-size:16px">&#8202;</div></td></tr><tr><td align="center"><table role="presentation" cellspacing="0" cellpadding="0" border="0"><tr><td style="vertical-align: middle;" ><table role="presentation" width="100%" border="0" cellpadding="0" cellspacing="0"><tr><td style="vertical-align: middle;" width="18" ><img src="https://img.markastorage.com/zi738ft4vo/4b482950f7eb196da29f8a05c42a04.png" width="18" border="0" style="min-width:18px; width:18px; height: auto; display: block;"></td><td style="width:10px; min-width:10px;" width="10">&#8202;</td><td style="vertical-align: middle;" width="18" ><img src="https://img.markastorage.com/zi738ft4vo/d379976cea05b2b2d112f2d9e4bfe6.png" width="18" border="0" style="min-width:18px; width:18px; height: auto; display: block;"></td><td style="width:10px; min-width:10px;" width="10">&#8202;</td><td style="vertical-align: middle;" width="18" ><img src="https://img.markastorage.com/zi738ft4vo/420096c25ab5267a15ad9eb2bf3d29.png" width="18" border="0" style="min-width:18px; width:18px; height: auto; display: block;"></td></tr></table></td></tr></table></td></tr><tr ><td aria-hidden="true"><div style="line-height:16px; height:16px; font-size:16px">&#8202;</div></td></tr></table></td></tr></table></td><td style="width:16px; min-width:16px;" width="16">&#8202;</td><td style="vertical-align: middle;" ><table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0"><tr><td ><table role="presentation" width="100%" border="0" cellpadding="0" cellspacing="0"><tr><td width="100%" style="border-bottom-width:1px;border-bottom-color:#e0e0e0;border-bottom-style:solid; vertical-align: middle;" ><table role="presentation" width="100%" border="0" cellpadding="0" cellspacing="0"><tr ><td aria-hidden="true"><div style="line-height:12px; height:12px; font-size:12px">&#8202;</div></td></tr><tr><td style="vertical-align: middle;" ><table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0"><tr><td align="center" ><table role="presentation" width="100%" border="0" cellpadding="0" cellspacing="0"><tr><td width="100%" ><table role="presentation" width="100%" border="0" cellpadding="0" cellspacing="0"><tr><td ><div style="line-height:28px;text-align:left;"><span style="color:#101828;font-weight:600;font-family:Inter,Arial,sans-serif;font-size:20px;line-height:28px;text-align:left;">JAMA T S</span></div></td></tr><tr><td ><div style="line-height:24px;text-align:left;"><span style="color:#667085;font-family:Inter,Arial,sans-serif;font-size:15px;line-height:24px;text-align:left;">ACCOUNT MANAGER</span></div></td></tr></table></td></tr></table></td></tr></table></td><td style="width:8px; min-width:8px;" width="8">&#8202;</td><td style="vertical-align: middle;" width="88" ><img src="https://img.markastorage.com/zi738ft4vo/b28852c5e53f59dba962da55177d81.png" width="88" border="0" style="min-width:88px; width:88px; height: auto; display: block;"></td></tr><tr ><td aria-hidden="true"><div style="line-height:12px; height:12px; font-size:12px">&#8202;</div></td></tr></table></td></tr><tr><td aria-hidden="true"><div style="line-height:16px; height:16px; font-size:16px">&#8202;</div></td></tr><tr><td width="100%" ><table role="presentation" width="100%" border="0" cellpadding="0" cellspacing="0"><tr><td width="100%" style="vertical-align: middle;" ><table role="presentation" width="100%" border="0" cellpadding="0" cellspacing="0"><tr><td style="vertical-align: middle;" width="16" ><img src="https://img.markastorage.com/zi738ft4vo/4298f8c370e5ee0a987b9c6bec7df8.png" width="16" border="0" style="min-width:16px; width:16px; height: auto; display: block;"></td><td style="width:8px; min-width:8px;" width="8">&#8202;</td><td style="vertical-align: middle;" ><div style="line-height:24px;text-align:left;"><span style="color:#5a57ff;font-family:Inter,Arial,sans-serif;font-size:15px;line-height:24px;text-align:left;"><a style="color:#5a57ff;text-decoration:none;" href="mailto:jama@soleyb2b.com" target="_blank">jama@soleyb2b.com</a></span></div></td></tr></table></td></tr><tr><td aria-hidden="true"><div style="line-height:8px; height:8px; font-size:8px">&#8202;</div></td></tr><tr><td width="100%" style="vertical-align: middle;" ><table role="presentation" width="100%" border="0" cellpadding="0" cellspacing="0"><tr><td style="vertical-align: middle;" width="16" ><img src="https://img.markastorage.com/zi738ft4vo/542a40c1b3d0d0f5eba145b9743e4c.png" width="16" border="0" style="min-width:16px; width:16px; height: auto; display: block;"></td><td style="width:8px; min-width:8px;" width="8">&#8202;</td><td style="vertical-align: middle;" ><div style="line-height:24px;text-align:left;"><span style="color:#5a57ff;font-family:Inter,Arial,sans-serif;font-size:15px;line-height:24px;text-align:left;">soleyb2b.com</span></div></td></tr></table></td></tr><tr><td aria-hidden="true"><div style="line-height:8px; height:8px; font-size:8px">&#8202;</div></td></tr><tr><td width="100%" style="vertical-align: middle;" ><table role="presentation" width="100%" border="0" cellpadding="0" cellspacing="0"><tr><td style="vertical-align: middle;" width="16" ><img src="https://img.markastorage.com/zi738ft4vo/81bbc9423a68f488d249ae656c5728.png" width="16" border="0" style="min-width:16px; width:16px; height: auto; display: block;"></td><td style="width:8px; min-width:8px;" width="8">&#8202;</td><td style="vertical-align: middle;" ><div style="line-height:24px;text-align:left;"><span style="color:#101828;font-family:Inter,Arial,sans-serif;font-size:15px;line-height:24px;text-align:left;">+86 151 5895 4650</span></div></td></tr></table></td></tr><tr><td aria-hidden="true"><div style="line-height:8px; height:8px; font-size:8px">&#8202;</div></td></tr><tr><td width="100%" style="vertical-align: middle;" ><table role="presentation" width="100%" border="0" cellpadding="0" cellspacing="0"><tr><td style="vertical-align: middle;" width="16" ><img src="https://img.markastorage.com/zi738ft4vo/e00f339be87dc23d174464bbe22d52.png" width="16" border="0" style="min-width:16px; width:16px; height: auto; display: block;"></td><td style="width:8px; min-width:8px;" width="8">&#8202;</td><td style="vertical-align: middle;" ><div style="line-height:24px;text-align:left;"><span style="color:#101828;font-family:Inter,Arial,sans-serif;font-size:15px;line-height:24px;text-align:left;">Room 12A07, 12A Floor, Building A2, Ningbo, China</span></div></td></tr></table></td></tr></table></td></tr></table></td></tr></table></td></tr><tr ><td aria-hidden="true"><div style="line-height:16px; height:16px; font-size:16px">&#8202;</div></td></tr></table></td></tr></table></td></tr></table>',
  textLines: [
    "JAMA T S",
    "ACCOUNT MANAGER",
    "",
    "jama@soleyb2b.com",
    "soleyb2b.com",
    "+86 151 5895 4650",
    "Room 12A07, 12A Floor, Building A2, Ningbo, China",
  ],
};

const AMBER_SIGNATURE: EmailSignature = {
  html:
    '<table role="presentation" cellspacing="0" cellpadding="0" border="0"><tr><td width="600"><table role="presentation" cellspacing="0" cellpadding="0" border="0"><tr><td width="600" style="background-color:#ffffff; vertical-align: middle; padding-left:16px; padding-right:16px;" bgcolor="#ffffff" ><table role="presentation" width="100%" border="0" cellpadding="0" cellspacing="0"><tr ><td aria-hidden="true"><div style="line-height:16px; height:16px; font-size:16px">&#8202;</div></td></tr><tr><td style="vertical-align: middle;" ><table role="presentation" cellspacing="0" cellpadding="0" border="0"><tr><td align="center" style="border-radius:12px; padding-left:16px; padding-right:16px;" ><table role="presentation" width="100%" border="0" cellpadding="0" cellspacing="0"><tr ><td aria-hidden="true"><div style="line-height:16px; height:16px; font-size:16px">&#8202;</div></td></tr><tr><td width="136" align="center"><img src="https://img.markastorage.com/zi738ft4vo/7207e09bcc848ab8187a6c3ff18dc4.png" width="136" border="0" style="min-width:136px; width:136px; border-radius:16px; height: auto; display: block;"></td></tr><tr><td aria-hidden="true"><div style="line-height:16px; height:16px; font-size:16px">&#8202;</div></td></tr><tr><td align="center"><table role="presentation" cellspacing="0" cellpadding="0" border="0"><tr><td style="vertical-align: middle;" ><table role="presentation" width="100%" border="0" cellpadding="0" cellspacing="0"><tr><td style="vertical-align: middle;" width="18" ><img src="https://img.markastorage.com/zi738ft4vo/bca689d045bb8d09207d7c0c3c0577.png" width="18" border="0" style="min-width:18px; width:18px; height: auto; display: block;"></td><td style="width:10px; min-width:10px;" width="10">&#8202;</td><td style="vertical-align: middle;" width="18" ><img src="https://img.markastorage.com/zi738ft4vo/b0e1d76e1542ebc4cd5eb680e19091.png" width="18" border="0" style="min-width:18px; width:18px; height: auto; display: block;"></td><td style="width:10px; min-width:10px;" width="10">&#8202;</td><td style="vertical-align: middle;" width="18" ><img src="https://img.markastorage.com/zi738ft4vo/8f9283fb0b3ac96b405ef04dcde599.png" width="18" border="0" style="min-width:18px; width:18px; height: auto; display: block;"></td></tr></table></td></tr></table></td></tr><tr ><td aria-hidden="true"><div style="line-height:16px; height:16px; font-size:16px">&#8202;</div></td></tr></table></td></tr></table></td><td style="width:16px; min-width:16px;" width="16">&#8202;</td><td style="vertical-align: middle;" ><table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0"><tr><td ><table role="presentation" width="100%" border="0" cellpadding="0" cellspacing="0"><tr><td width="100%" style="border-bottom-width:1px;border-bottom-color:#e0e0e0;border-bottom-style:solid; vertical-align: middle;" ><table role="presentation" width="100%" border="0" cellpadding="0" cellspacing="0"><tr ><td aria-hidden="true"><div style="line-height:12px; height:12px; font-size:12px">&#8202;</div></td></tr><tr><td style="vertical-align: middle;" ><table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0"><tr><td align="center" ><table role="presentation" width="100%" border="0" cellpadding="0" cellspacing="0"><tr><td width="100%" ><table role="presentation" width="100%" border="0" cellpadding="0" cellspacing="0"><tr><td ><div style="line-height:28px;text-align:left;"><span style="color:#101828;font-weight:600;font-family:Inter,Arial,sans-serif;font-size:20px;line-height:28px;text-align:left;">AMBER LEE</span></div></td></tr><tr><td ><div style="line-height:24px;text-align:left;"><span style="color:#667085;font-family:Inter,Arial,sans-serif;font-size:15px;line-height:24px;text-align:left;">CO-FOUNDER</span></div></td></tr></table></td></tr></table></td></tr></table></td><td style="width:8px; min-width:8px;" width="8">&#8202;</td><td style="vertical-align: middle;" width="88" ><img src="https://img.markastorage.com/zi738ft4vo/c38df1ccb9632671ae2eeed7af5d3c.png" width="88" border="0" style="min-width:88px; width:88px; height: auto; display: block;"></td></tr><tr ><td aria-hidden="true"><div style="line-height:12px; height:12px; font-size:12px">&#8202;</div></td></tr></table></td></tr><tr><td aria-hidden="true"><div style="line-height:16px; height:16px; font-size:16px">&#8202;</div></td></tr><tr><td width="100%" ><table role="presentation" width="100%" border="0" cellpadding="0" cellspacing="0"><tr><td width="100%" style="vertical-align: middle;" ><table role="presentation" width="100%" border="0" cellpadding="0" cellspacing="0"><tr><td style="vertical-align: middle;" width="16" ><img src="https://img.markastorage.com/zi738ft4vo/7d33bbeb78cf62968419cddc43f1bb.png" width="16" border="0" style="min-width:16px; width:16px; height: auto; display: block;"></td><td style="width:8px; min-width:8px;" width="8">&#8202;</td><td style="vertical-align: middle;" ><div style="line-height:24px;text-align:left;"><span style="color:#5a57ff;font-family:Inter,Arial,sans-serif;font-size:15px;line-height:24px;text-align:left;"><a style="color:#5a57ff;text-decoration:none;" href="mailto:amber@huanda.shop" target="_blank">amber@huanda.shop</a></span></div></td></tr></table></td></tr><tr><td aria-hidden="true"><div style="line-height:8px; height:8px; font-size:8px">&#8202;</div></td></tr><tr><td width="100%" style="vertical-align: middle;" ><table role="presentation" width="100%" border="0" cellpadding="0" cellspacing="0"><tr><td style="vertical-align: middle;" width="16" ><img src="https://img.markastorage.com/zi738ft4vo/43d2add5a763f08bf61bd3d96c5455.png" width="16" border="0" style="min-width:16px; width:16px; height: auto; display: block;"></td><td style="width:8px; min-width:8px;" width="8">&#8202;</td><td style="vertical-align: middle;" ><div style="line-height:24px;text-align:left;"><span style="color:#5a57ff;font-family:Inter,Arial,sans-serif;font-size:15px;line-height:24px;text-align:left;">huanda.shop</span></div></td></tr></table></td></tr><tr><td aria-hidden="true"><div style="line-height:8px; height:8px; font-size:8px">&#8202;</div></td></tr><tr><td width="100%" style="vertical-align: middle;" ><table role="presentation" width="100%" border="0" cellpadding="0" cellspacing="0"><tr><td style="vertical-align: middle;" width="16" ><img src="https://img.markastorage.com/zi738ft4vo/748342cd6275a493bd9eedbf66ad4f.png" width="16" border="0" style="min-width:16px; width:16px; height: auto; display: block;"></td><td style="width:8px; min-width:8px;" width="8">&#8202;</td><td style="vertical-align: middle;" ><div style="line-height:24px;text-align:left;"><span style="color:#101828;font-family:Inter,Arial,sans-serif;font-size:15px;line-height:24px;text-align:left;">+852 70768992</span></div></td></tr></table></td></tr><tr><td aria-hidden="true"><div style="line-height:8px; height:8px; font-size:8px">&#8202;</div></td></tr><tr><td width="100%" style="vertical-align: middle;" ><table role="presentation" width="100%" border="0" cellpadding="0" cellspacing="0"><tr><td style="vertical-align: middle;" width="16" ><img src="https://img.markastorage.com/zi738ft4vo/e1cca66ae5c8f45db57ec9750a99b2.png" width="16" border="0" style="min-width:16px; width:16px; height: auto; display: block;"></td><td style="width:8px; min-width:8px;" width="8">&#8202;</td><td style="vertical-align: middle;" ><div style="line-height:24px;text-align:left;"><span style="color:#101828;font-family:Inter,Arial,sans-serif;font-size:15px;line-height:24px;text-align:left;">Room 501, Building 19, Huguangyin, Yinzhou District, Ningbo City, Zhejiang Province. </span></div></td></tr></table></td></tr></table></td></tr></table></td></tr></table></td></tr><tr ><td aria-hidden="true"><div style="line-height:16px; height:16px; font-size:16px">&#8202;</div></td></tr></table></td></tr></table></td></tr></table>',
  textLines: [
    "AMBER LEE",
    "CO-FOUNDER",
    "",
    "amber@huanda.shop",
    "huanda.shop",
    "+852 70768992",
    "+86 180 6742 5909",
    "Room 501, Building 19, Huguangyin, Yinzhou District, Ningbo City, Zhejiang Province.",
  ],
};

/** Keyed by the exact sending mailbox address — never by the logged-in user. */
const SIGNATURES_BY_MAILBOX: Record<string, EmailSignature> = {
  "jama@soleyb2b.com": JAMA_SIGNATURE,
  "amber@huanda.shop": AMBER_SIGNATURE,
};

export function getSignatureForMailbox(emailAddress: string): EmailSignature | null {
  return SIGNATURES_BY_MAILBOX[emailAddress.trim().toLowerCase()] ?? null;
}

export function escapeHtml(input: string): string {
  return input
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

/**
 * User-typed plain text -> safe paragraph HTML. Escapes first, so nothing
 * the sender typed can be interpreted as markup; only then adds <p>/<br>.
 */
export function textToParagraphHtml(plainText: string): string {
  const normalized = plainText.replace(/\r\n/g, "\n").trim();
  if (!normalized) return "";
  return normalized
    .split(/\n{2,}/)
    .map((para) => `<p style="margin:0 0 14px 0;">${escapeHtml(para).replace(/\n/g, "<br>")}</p>`)
    .join("\n");
}

/** Full outbound HTML body: the sender's text, then the signature, exactly once. */
export function buildOutboundHtml(plainBody: string, signature: EmailSignature | null): string {
  const bodyHtml = textToParagraphHtml(plainBody);
  const parts = signature ? [bodyHtml, '<div style="margin-top:8px;">' + signature.html + "</div>"] : [bodyHtml];
  return (
    '<html><body style="margin:0;padding:0;font-family:Inter,Arial,sans-serif;">' +
    parts.join("\n") +
    "</body></html>"
  );
}

/** Full outbound plain-text body: the sender's text, then the signature, exactly once. */
export function buildOutboundText(plainBody: string, signature: EmailSignature | null): string {
  const trimmed = plainBody.replace(/\r\n/g, "\n").trim();
  if (!signature) return trimmed;
  return `${trimmed}\n\n${signature.textLines.join("\n")}`;
}
