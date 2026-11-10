import { createCipheriv, createDecipheriv, randomBytes, scryptSync } from "node:crypto";
import { getEnv } from "@/env";

/**
 * AES-256-GCM encryption for mailbox credentials (SMTP/IMAP passwords,
 * API keys, OAuth refresh tokens). Key resolution:
 *   1. EMAIL_ENCRYPTION_KEY env var (base64-encoded 32 bytes) — preferred;
 *   2. deterministic fallback derived from SESSION_SECRET (so the system
 *      works before an explicit key is provisioned; set the env var to
 *      rotate/own the key explicitly).
 * Format: v1.<base64 iv>.<base64 tag>.<base64 ciphertext>
 */

let cachedKey: Buffer | null = null;

function key(): Buffer {
  if (cachedKey) return cachedKey;
  const env = getEnv();
  const explicit = (env as unknown as Record<string, string | undefined>).EMAIL_ENCRYPTION_KEY;
  if (explicit) {
    const buf = Buffer.from(explicit, "base64");
    if (buf.length !== 32) throw new Error("EMAIL_ENCRYPTION_KEY must be base64 of exactly 32 bytes");
    cachedKey = buf;
  } else {
    const secret = env.SESSION_SECRET ?? "ai-sales-email-fallback";
    cachedKey = scryptSync(secret, "ai-sales-email-credentials", 32);
  }
  return cachedKey!;
}

export function encryptSecrets(plain: Record<string, unknown>): string {
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", key(), iv);
  const ct = Buffer.concat([cipher.update(JSON.stringify(plain), "utf8"), cipher.final()]);
  const tag = cipher.getAuthTag();
  return `v1.${iv.toString("base64")}.${tag.toString("base64")}.${ct.toString("base64")}`;
}

export function decryptSecrets(blob: string): Record<string, unknown> {
  const [v, ivB64, tagB64, ctB64] = blob.split(".");
  if (v !== "v1" || !ivB64 || !tagB64 || !ctB64) throw new Error("invalid credential blob");
  const decipher = createDecipheriv("aes-256-gcm", key(), Buffer.from(ivB64, "base64"));
  decipher.setAuthTag(Buffer.from(tagB64, "base64"));
  const pt = Buffer.concat([decipher.update(Buffer.from(ctB64, "base64")), decipher.final()]);
  return JSON.parse(pt.toString("utf8")) as Record<string, unknown>;
}

/** Generate a base64 32-byte key for .env provisioning (prints to operator console only). */
export function generateEncryptionKey(): string {
  return randomBytes(32).toString("base64");
}
