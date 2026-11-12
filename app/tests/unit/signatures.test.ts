/**
 * Outbound signature composition — the highest-risk behaviours per the
 * task's own constraints: correct identity by SENDING MAILBOX (never the
 * logged-in user), exactly-once insertion, no cross-brand leakage, and
 * safe escaping of whatever the sender typed.
 */
import { describe, expect, it } from "vitest";
import {
  getSignatureForMailbox,
  escapeHtml,
  textToParagraphHtml,
  buildOutboundHtml,
  buildOutboundText,
} from "@/server/email/signatures";

describe("getSignatureForMailbox", () => {
  it("selects Jama's signature for Soley's mailbox", () => {
    const sig = getSignatureForMailbox("jama@soleyb2b.com");
    expect(sig).not.toBeNull();
    expect(sig!.html).toContain("JAMA T S");
    expect(sig!.html).toContain("mailto:jama@soleyb2b.com");
  });

  it("selects Amber's signature for Huanda's mailbox", () => {
    const sig = getSignatureForMailbox("amber@huanda.shop");
    expect(sig).not.toBeNull();
    expect(sig!.html).toContain("AMBER LEE");
    expect(sig!.html).toContain("mailto:amber@huanda.shop");
  });

  it("is case- and whitespace-insensitive on the mailbox address", () => {
    expect(getSignatureForMailbox(" Jama@SoleyB2B.com ")!.html).toContain("JAMA T S");
  });

  it("returns null for any mailbox that isn't Jama's or Amber's — never guesses", () => {
    expect(getSignatureForMailbox("someone-else@example.com")).toBeNull();
  });

  it("carries Jama's corrected office address, not the old one", () => {
    const sig = getSignatureForMailbox("jama@soleyb2b.com")!;
    expect(sig.html).toContain("Room 12A07, 12A Floor, Building A2, Ningbo, China");
    expect(sig.html).not.toContain("Room 9B13");
    expect(sig.textLines.join("\n")).toContain("Room 12A07, 12A Floor, Building A2, Ningbo, China");
  });

  it("preserves Jama's logo, portrait, links, email and phone untouched", () => {
    const sig = getSignatureForMailbox("jama@soleyb2b.com")!;
    expect(sig.html).toContain("https://img.markastorage.com/zi738ft4vo/286731a6d5727d99ad362059bd0ab8.png"); // portrait
    expect(sig.html).toContain("https://img.markastorage.com/zi738ft4vo/b28852c5e53f59dba962da55177d81.png"); // logo
    expect(sig.html).toContain("+86 151 5895 4650");
    expect(sig.html).toContain('href="mailto:jama@soleyb2b.com"');
  });
});

describe("escapeHtml", () => {
  it("escapes all five special characters", () => {
    expect(escapeHtml(`<script>&"'</script>`)).toBe("&lt;script&gt;&amp;&quot;&#39;&lt;/script&gt;");
  });

  it("passes non-Latin text through untouched", () => {
    expect(escapeHtml("黄静 回复：RE")).toBe("黄静 回复：RE");
  });
});

describe("textToParagraphHtml", () => {
  it("escapes typed text BEFORE turning it into markup — no injected tags survive", () => {
    const html = textToParagraphHtml("Hello <b>world</b>");
    expect(html).not.toContain("<b>world</b>");
    expect(html).toContain("&lt;b&gt;world&lt;/b&gt;");
  });

  it("preserves paragraph breaks and single line breaks", () => {
    const html = textToParagraphHtml("Line one\nLine two\n\nSecond paragraph");
    expect(html.match(/<p /g)?.length).toBe(2);
    expect(html).toContain("Line one<br>Line two");
    expect(html).toContain("Second paragraph");
  });

  it("returns empty string for empty/whitespace-only input", () => {
    expect(textToParagraphHtml("   \n  ")).toBe("");
  });
});

describe("buildOutboundHtml / buildOutboundText — exactly-once signature insertion", () => {
  const jama = getSignatureForMailbox("jama@soleyb2b.com");
  const amber = getSignatureForMailbox("amber@huanda.shop");

  it("appends the signature exactly once in the HTML body", () => {
    const html = buildOutboundHtml("Thanks for your interest.", jama);
    const occurrences = html.split("mailto:jama@soleyb2b.com").length - 1;
    expect(occurrences).toBe(1);
  });

  it("appends the signature exactly once in the plain-text body", () => {
    const text = buildOutboundText("Thanks for your interest.", jama);
    const occurrences = text.split("JAMA T S").length - 1;
    expect(occurrences).toBe(1);
  });

  it("never leaks Amber's identity into a Jama-signed email, or vice versa", () => {
    const jamaHtml = buildOutboundHtml("Hello", jama);
    const amberHtml = buildOutboundHtml("Hello", amber);
    expect(jamaHtml).not.toContain("AMBER LEE");
    expect(jamaHtml).not.toContain("amber@huanda.shop");
    expect(amberHtml).not.toContain("JAMA T S");
    expect(amberHtml).not.toContain("jama@soleyb2b.com");
  });

  it("repeated calls with different signatures never contaminate each other (no shared mutable state)", () => {
    const first = buildOutboundText("A", jama);
    const second = buildOutboundText("B", amber);
    const third = buildOutboundText("C", jama);
    expect(first).toContain("JAMA T S");
    expect(second).toContain("AMBER LEE");
    expect(third).toContain("JAMA T S");
    expect(third).not.toContain("AMBER LEE");
  });

  it("produces no signature block at all when the mailbox has none configured", () => {
    const html = buildOutboundHtml("Just checking in.", null);
    expect(html).not.toContain("mailto:");
    expect(html).toContain("Just checking in.");
  });

  it("carries Chinese reply text through correctly alongside the signature", () => {
    const text = buildOutboundText("谢谢您的回复，我们稍后联系。", jama);
    expect(text).toContain("谢谢您的回复，我们稍后联系。");
    expect(text).toContain("JAMA T S");
  });
});
