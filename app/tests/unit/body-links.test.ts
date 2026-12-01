import { describe, expect, it } from "vitest";
import { segmentBodyLinks } from "@/server/email/body-links";

describe("segmentBodyLinks", () => {
  it("returns the text unchanged when there are no links", () => {
    expect(segmentBodyLinks("Hi Xia, just checking in.")).toEqual([
      { type: "text", value: "Hi Xia, just checking in." },
    ]);
  });

  it("turns a labeled link into a clean anchor, dropping the raw url from the visible text", () => {
    const segments = segmentBodyLinks("Book time with me ( https://example.com/a?x=1 )");
    expect(segments).toEqual([
      { type: "link", label: "Book time with me", href: "https://example.com/a?x=1" },
    ]);
  });

  it("turns a bare, unlabeled url into a generic short link", () => {
    const segments = segmentBodyLinks("See https://u18425217.ct.sendgrid.net/ls/click?upn=abc for details");
    expect(segments).toEqual([
      { type: "text", value: "See " },
      { type: "link", label: "link", href: "https://u18425217.ct.sendgrid.net/ls/click?upn=abc" },
      { type: "text", value: " for details" },
    ]);
  });

  it("handles several labeled links on the same line", () => {
    const segments = segmentBodyLinks("icon1.png ( https://a.test/1 ) icon2.png ( https://a.test/2 )");
    expect(segments.filter((s) => s.type === "link")).toEqual([
      { type: "link", label: "icon1.png", href: "https://a.test/1" },
      { type: "link", label: "icon2.png", href: "https://a.test/2" },
    ]);
  });

  it("stays fast on a long line with no parentheses at all (no quadratic blowup)", () => {
    const longLine = "a".repeat(160_000);
    const start = Date.now();
    segmentBodyLinks(longLine);
    expect(Date.now() - start).toBeLessThan(1000);
  });

  it("never turns a non-http(s) scheme into a clickable link", () => {
    const segments = segmentBodyLinks("click ( javascript:alert(1) )");
    expect(segments.some((s) => s.type === "link")).toBe(false);
    const joined = segments.map((s) => (s.type === "text" ? s.value : "")).join("");
    expect(joined).toContain("javascript:alert(1)");
  });
});
