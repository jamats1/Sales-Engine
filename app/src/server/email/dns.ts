import { promises as dns } from "node:dns";
import type { EmailDomainStatus } from "./types";

/**
 * Real DNS verification for sending domains. A record is only reported
 * "valid" when the actual DNS checks pass — never claimed otherwise, and
 * DNS is only ever READ, never modified.
 */
export interface DomainDnsResult {
  spf: EmailDomainStatus;
  dkim: EmailDomainStatus;
  dmarc: EmailDomainStatus;
  checkedAt: string;
}

async function resolveTxt(name: string): Promise<string[][]> {
  try {
    return await dns.resolveTxt(name);
  } catch {
    return [];
  }
}

async function resolveCname(name: string): Promise<string[]> {
  try {
    return await dns.resolveCname(name);
  } catch {
    return [];
  }
}

export async function checkDomainDns(domain: string, dkimSelector = "default"): Promise<DomainDnsResult> {
  const spfTxts = await resolveTxt(domain);
  const hasSpf = spfTxts.some((records) => records.some((r) => r.startsWith("v=spf1")));

  // DKIM: try common selectors used by sending platforms.
  const selectors = [dkimSelector, "google", "selector1", "selector2", "mail", "s1", "s2", "resend", "sendgrid"];
  let dkim: EmailDomainStatus = "missing";
  for (const sel of selectors) {
    const key = `${sel}._domainkey.${domain}`;
    const txt = await resolveTxt(key);
    const cname = await resolveCname(key);
    if (txt.some((r) => r.some((s) => s.includes("v=DKIM1"))) || cname.length > 0) {
      dkim = "valid";
      break;
    }
  }

  const dmarcTxts = await resolveTxt(`_dmarc.${domain}`);
  const hasDmarc = dmarcTxts.some((records) => records.some((r) => r.startsWith("v=DMARC1")));

  return {
    spf: hasSpf ? "valid" : "missing",
    dkim,
    dmarc: hasDmarc ? "valid" : "missing",
    checkedAt: new Date().toISOString(),
  };
}

/** Human instructions shown in the UI (DNS is never modified by the app). */
export function dnsInstructions(domain: string): { record: string; type: string; host: string; value: string; purpose: string }[] {
  return [
    { record: "SPF", type: "TXT", host: domain, value: "v=spf1 include:<your-sending-provider> ~all", purpose: "Authorizes providers to send for this domain" },
    { record: "DKIM", type: "TXT", host: `selector._domainkey.${domain}`, value: "v=DKIM1; k=rsa; p=<public-key-from-provider>", purpose: "Cryptographic signature for outgoing mail" },
    { record: "DMARC", type: "TXT", host: `_dmarc.${domain}`, value: "v=DMARC1; p=quarantine; rua=mailto:dmarc@" + domain, purpose: "Tells receivers how to handle failures" },
  ];
}
