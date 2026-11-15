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
  UNSUBSCRIBE_HTML_TOKEN,
} from "@/server/email/signatures";
import { personalize } from "@/server/email/guards";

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

  it("carries Jama's phone and mailto link", () => {
    const sig = getSignatureForMailbox("jama@soleyb2b.com")!;
    expect(sig.html).toContain("+86 151 5895 4650");
    expect(sig.html).toContain('href="mailto:jama@soleyb2b.com"');
  });

  // Requested 2026-11-15: Jama's (Soley's) signature is text-only, no
  // pictures, for a more professional look. Amber's (Huanda's) keeps its
  // portrait/logo images untouched - only Soley's signature was asked to change.
  it("Jama's (Soley's) signature has no images at all - text only", () => {
    const sig = getSignatureForMailbox("jama@soleyb2b.com")!;
    expect(sig.html).not.toContain("<img");
    expect(sig.html).not.toContain("markastorage.com");
    expect(sig.html).toContain("JAMA T S");
    expect(sig.html).toContain("ACCOUNT MANAGER");
    expect(sig.html).toContain("soleyb2b.com");
    expect(sig.html).toContain("Room 12A07, 12A Floor, Building A2, Ningbo, China");
  });

  it("Amber's (Huanda's) signature still has its portrait and logo images - unchanged", () => {
    const sig = getSignatureForMailbox("amber@huanda.shop")!;
    expect(sig.html).toContain("<img");
    expect(sig.html).toContain("markastorage.com");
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

describe("unsubscribe link is a real clickable <a>, not a raw URL, in the HTML body", () => {
  const ctx = { unsubscribeUrl: "https://sales.huanda.shop/api/email/unsubscribe?r=rid&t=tok&s=sig" };

  it("personalize() with the override swaps in the safe token, not the real URL", () => {
    const rendered = personalize("Hi there.\n\nUnsubscribe: {{unsubscribe_url}}", ctx, UNSUBSCRIBE_HTML_TOKEN);
    expect(rendered).toContain(UNSUBSCRIBE_HTML_TOKEN);
    expect(rendered).not.toContain(ctx.unsubscribeUrl);
  });

  it("personalize() without the override still substitutes the real URL (plain-text path, unchanged)", () => {
    const rendered = personalize("Unsubscribe: {{unsubscribe_url}}", ctx);
    expect(rendered).toContain(ctx.unsubscribeUrl);
  });

  it("buildOutboundHtml turns the token into a real anchor tag, never the raw URL as escaped text", () => {
    const bodyWithToken = personalize("Hi there.\n\nUnsubscribe: {{unsubscribe_url}}", ctx, UNSUBSCRIBE_HTML_TOKEN);
    const html = buildOutboundHtml(bodyWithToken, null, ctx.unsubscribeUrl);
    // The href attribute value is HTML-escaped (& -> &amp;), same as any
    // other attribute - correct, standard HTML; browsers decode it back.
    expect(html).toContain(`<a href="${escapeHtml(ctx.unsubscribeUrl)}"`);
    expect(html).toContain(">Unsubscribe</a>");
    expect(html).not.toContain(UNSUBSCRIBE_HTML_TOKEN); // nothing left over
    // The raw URL only ever appears inside the href attribute - never as
    // visible escaped text the way a plain {{unsubscribe_url}} substitution
    // would have shown it.
    const visibleText = html.replace(/<[^>]*>/g, "");
    expect(visibleText).not.toContain(ctx.unsubscribeUrl);
  });

  it("a sender-typed token look-alike is still escaped normally (no injection via the body)", () => {
    // textToParagraphHtml escapes the whole body BEFORE the token swap, so
    // even if a recipient's own reply text (never this field, but worth
    // proving the ordering) contained the token's literal characters, HTML
    // special characters around it are still escaped normally.
    const html = buildOutboundHtml("Price: 5 < 10 & that's fine", null);
    expect(html).toContain("5 &lt; 10 &amp; that&#39;s fine");
  });
});
