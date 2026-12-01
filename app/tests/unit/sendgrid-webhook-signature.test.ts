import { generateKeyPairSync, sign as cryptoSign } from "node:crypto";
import { describe, expect, it } from "vitest";
import { verifySendGridSignature } from "@/server/email/webhook-verify";

/**
 * Simulates exactly what SendGrid's Event Webhook signs: ECDSA (whatever
 * curve the key uses) over SHA-256(timestamp + rawBody), DER-encoded
 * signature, base64. Confirmed against SendGrid's own Node.js helper
 * (sendgrid/sendgrid-nodejs, packages/eventwebhook) 2026-12-01.
 */
function signLikeSendGrid(privateKeyPem: string, timestamp: string, rawBody: string): string {
  const data = Buffer.from(timestamp + rawBody, "utf8");
  const signature = cryptoSign("sha256", data, { key: privateKeyPem, dsaEncoding: "der" });
  return signature.toString("base64");
}

describe("verifySendGridSignature", () => {
  const { publicKey, privateKey } = generateKeyPairSync("ec", { namedCurve: "P-256" });
  const privatePem = privateKey.export({ type: "pkcs8", format: "pem" }).toString();
  const publicPem = publicKey.export({ type: "spki", format: "pem" }).toString();
  // SendGrid's dashboard hands you the bare base64 body, no PEM armor —
  // strip it to simulate that real-world input shape.
  const bareBase64Key = publicPem.replace(/-----(BEGIN|END) PUBLIC KEY-----/g, "").replace(/\s/g, "");

  const timestamp = "1733000000";
  const body = JSON.stringify([{ event: "bounce", email: "a@example.com", sg_event_id: "evt1" }]);

  it("accepts a genuine signature with the bare base64 key (no PEM armor)", () => {
    const signature = signLikeSendGrid(privatePem, timestamp, body);
    expect(verifySendGridSignature(bareBase64Key, timestamp, body, signature)).toBe(true);
  });

  it("accepts a genuine signature when the key is already full PEM", () => {
    const signature = signLikeSendGrid(privatePem, timestamp, body);
    expect(verifySendGridSignature(publicPem, timestamp, body, signature)).toBe(true);
  });

  it("rejects when the body was tampered with after signing", () => {
    const signature = signLikeSendGrid(privatePem, timestamp, body);
    const tamperedBody = body.replace("bounce", "delivered");
    expect(verifySendGridSignature(bareBase64Key, timestamp, tamperedBody, signature)).toBe(false);
  });

  it("rejects when the timestamp was tampered with after signing", () => {
    const signature = signLikeSendGrid(privatePem, timestamp, body);
    expect(verifySendGridSignature(bareBase64Key, "1733000001", body, signature)).toBe(false);
  });

  it("rejects a signature produced by a different key pair", () => {
    const other = generateKeyPairSync("ec", { namedCurve: "P-256" });
    const otherSignature = signLikeSendGrid(other.privateKey.export({ type: "pkcs8", format: "pem" }).toString(), timestamp, body);
    expect(verifySendGridSignature(bareBase64Key, timestamp, body, otherSignature)).toBe(false);
  });

  it("fails closed on garbage input instead of throwing", () => {
    expect(verifySendGridSignature(bareBase64Key, timestamp, body, "not-valid-base64-signature!!")).toBe(false);
    expect(verifySendGridSignature("not a key", timestamp, body, "AAAA")).toBe(false);
  });

  it("fails closed when any required argument is empty", () => {
    const signature = signLikeSendGrid(privatePem, timestamp, body);
    expect(verifySendGridSignature("", timestamp, body, signature)).toBe(false);
    expect(verifySendGridSignature(bareBase64Key, "", body, signature)).toBe(false);
    expect(verifySendGridSignature(bareBase64Key, timestamp, "", signature)).toBe(false);
    expect(verifySendGridSignature(bareBase64Key, timestamp, body, "")).toBe(false);
  });
});
