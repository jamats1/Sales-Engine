/**
 * SendGrid Event Webhook signature verification — ECDSA over
 * SHA-256(timestamp + rawBody), DER-encoded signature, base64. Confirmed
 * against SendGrid's own Node.js helper (sendgrid/sendgrid-nodejs,
 * packages/eventwebhook/src/eventwebhook.js) and Twilio's Event Webhook
 * security docs, 2026-12-01.
 *
 * shortcut: the exact byte format SendGrid's dashboard hands you for the
 * public key (bare base64 SPKI DER vs. a raw EC point) isn't confirmed
 * against a real SendGrid account — none is available in this
 * environment. This handles both a full PEM block and a bare base64
 * string by wrapping it in PEM armor. If a real key turns out to need
 * different handling, `createPublicKey` throws and this fails closed
 * (returns false) rather than silently passing — upgrade once a real
 * account's test-webhook delivery confirms the actual format.
 */
import { createPublicKey, verify as cryptoVerify } from "node:crypto";

function toPemPublicKey(rawKey: string): string {
  const trimmed = rawKey.trim();
  if (trimmed.includes("BEGIN PUBLIC KEY")) return trimmed;
  return `-----BEGIN PUBLIC KEY-----\n${trimmed}\n-----END PUBLIC KEY-----\n`;
}

/** Never throws — any malformed key, signature, or mismatch returns
 *  false. Failing closed is the only safe behavior for a signature check. */
export function verifySendGridSignature(
  publicKeyRaw: string,
  timestamp: string,
  rawBody: string,
  signatureBase64: string,
): boolean {
  if (!publicKeyRaw || !timestamp || !rawBody || !signatureBase64) return false;
  try {
    const key = createPublicKey({ key: toPemPublicKey(publicKeyRaw), format: "pem" });
    const data = Buffer.from(timestamp + rawBody, "utf8");
    const signature = Buffer.from(signatureBase64, "base64");
    return cryptoVerify("sha256", data, { key, dsaEncoding: "der" }, signature);
  } catch {
    return false;
  }
}
