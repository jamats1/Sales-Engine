import { describe, it, expect } from "vitest";
import { parseMimeEmail } from "@/server/email/mime-parser";

describe("MIME Parser", () => {
  it("parses base64-encoded plain-text email", async () => {
    const raw = `From: sender@example.com
To: recipient@example.com
Subject: Test Base64 Email
Date: Mon, 1 Jan 2024 00:00:00 +0000
Message-ID: <test1@example.com>
MIME-Version: 1.0
Content-Type: text/plain; charset="UTF-8"
Content-Transfer-Encoding: base64

SGVsbG8gV29ybGQhIFRoaXMgaXMgYSBiYXNlNjQgZW5jb2RlZCBlbWFpbC4=
`;
    const parsed = await parseMimeEmail(raw);
    expect(parsed.bodyText).toBe("Hello World! This is a base64 encoded email.");
    expect(parsed.fromAddress).toBe("sender@example.com");
    expect(parsed.subject).toBe("Test Base64 Email");
    expect(parsed.messageId).toBe("<test1@example.com>");
  });

  it("parses base64-encoded HTML email", async () => {
    const raw = `From: html@example.com
To: recipient@example.com
Subject: HTML Email Test
Date: Mon, 1 Jan 2024 00:00:00 +0000
Message-ID: <test2@example.com>
MIME-Version: 1.0
Content-Type: text/html; charset="UTF-8"
Content-Transfer-Encoding: base64

PGgxPkhlbGxvPC9oMT48cD5UaGlzIGlzIDxzdHJvbmc+SFRNTDwvc3Ryb25nPiBjb250ZW50LjwvcD4=
`;
    const parsed = await parseMimeEmail(raw);
    expect(parsed.bodyHtml).toContain("<h1>Hello</h1>");
    expect(parsed.bodyHtml).toContain("<strong>HTML</strong>");
    expect(parsed.bodyText).toContain("Hello");
    expect(parsed.bodyText).toContain("HTML");
  });

  it("parses multipart/alternative email", async () => {
    const raw = `From: multipart@example.com
To: recipient@example.com
Subject: Multipart Test
Date: Mon, 1 Jan 2024 00:00:00 +0000
Message-ID: <test3@example.com>
MIME-Version: 1.0
Content-Type: multipart/alternative; boundary="boundary1"

--boundary1
Content-Type: text/plain; charset="UTF-8"

Plain text version.
--boundary1
Content-Type: text/html; charset="UTF-8"

<html><body><p>HTML version.</p></body></html>
--boundary1--
`;
    const parsed = await parseMimeEmail(raw);
    expect(parsed.bodyText).toContain("Plain text version");
    expect(parsed.bodyHtml).toContain("<p>HTML version.</p>");
    expect(parsed.fromAddress).toBe("multipart@example.com");
  });

  it("parses multipart/mixed with attachment", async () => {
    const raw = `From: attach@example.com
To: recipient@example.com
Subject: Email with Attachment
Date: Mon, 1 Jan 2024 00:00:00 +0000
Message-ID: <test4@example.com>
MIME-Version: 1.0
Content-Type: multipart/mixed; boundary="boundary2"

--boundary2
Content-Type: text/plain; charset="UTF-8"

Here is the document you requested.
--boundary2
Content-Type: application/pdf; name="report.pdf"
Content-Transfer-Encoding: base64
Content-Disposition: attachment; filename="report.pdf"

JVBERi0xLjQKJeLjz9M=
--boundary2--
`;
    const parsed = await parseMimeEmail(raw);
    expect(parsed.bodyText).toContain("document you requested");
    expect(parsed.attachments.length).toBe(1);
    expect(parsed.attachments[0]?.filename).toBe("report.pdf");
    expect(parsed.attachments[0]?.contentType).toBe("application/pdf");
  });

  it("parses quoted-printable email", async () => {
    const raw = `From: qp@example.com
To: recipient@example.com
Subject: Quoted Printable
Date: Mon, 1 Jan 2024 00:00:00 +0000
Message-ID: <test5@example.com>
Content-Type: text/plain; charset="UTF-8"
Content-Transfer-Encoding: quoted-printable

Hello, this is a test with special characters: =C3=A9=C3=A0=C3=BC
and soft line breaks that should be joined.=
`;
    const parsed = await parseMimeEmail(raw);
    expect(parsed.bodyText).toContain("special characters: éàü");
  });

  it("handles Chinese and UTF-8 content", async () => {
    // Properly base64-encoded UTF-8 subject and body
    const raw = `From: chinese@example.com
To: recipient@example.com
Subject: =?UTF-8?B?5rWL6K+V6YKu5Lu25Li76aKY?=
Date: Mon, 1 Jan 2024 00:00:00 +0000
Message-ID: <test6@example.com>
Content-Type: text/plain; charset="UTF-8"
Content-Transfer-Encoding: base64

6L+Z5piv5Lit5paH5rWL6K+V5YaF5a65
`;
    const parsed = await parseMimeEmail(raw);
    expect(parsed.subject).toBe("测试邮件主题");
    expect(parsed.bodyText).toBe("这是中文测试内容");
  });

  it("sanitizes dangerous HTML", async () => {
    const raw = `From: evil@example.com
To: recipient@example.com
Subject: Malicious HTML
Date: Mon, 1 Jan 2024 00:00:00 +0000
Message-ID: <test7@example.com>
Content-Type: text/html; charset="UTF-8"

<html>
<body>
<p>Normal content</p>
<script>alert('xss')</script>
<img src=x onerror="alert('xss')">
<a href="javascript:alert('xss')">Click me</a>
<p>Safe content</p>
</body>
</html>
`;
    const parsed = await parseMimeEmail(raw);
    expect(parsed.bodyHtml).not.toContain("<script>");
    expect(parsed.bodyHtml).not.toContain("onerror");
    expect(parsed.bodyHtml).not.toContain("javascript:");
    expect(parsed.bodyHtml).toContain("Normal content");
    expect(parsed.bodyHtml).toContain("Safe content");
  });

  it("handles threaded replies with In-Reply-To and References", async () => {
    const raw = `From: reply@example.com
To: original@example.com
Subject: Re: Original Thread
Date: Mon, 1 Jan 2024 00:00:00 +0000
Message-ID: <reply1@example.com>
In-Reply-To: <original1@example.com>
References: <original1@example.com>
Content-Type: text/plain

This is a reply.
`;
    const parsed = await parseMimeEmail(raw);
    expect(parsed.inReplyTo).toBe("<original1@example.com>");
    expect(parsed.references).toContain("<original1@example.com>");
    expect(parsed.bodyText.trim()).toBe("This is a reply.");
  });

  it("handles malformed MIME gracefully", async () => {
    const raw = `From: broken@example.com
Subject: Malformed
Date: Mon, 1 Jan 2024 00:00:00 +0000
Message-ID: <malformed@example.com>

This is not valid MIME at all.
Just plain text with no headers.
`;
    const parsed = await parseMimeEmail(raw);
    // Should not throw, should have some content
    expect(parsed.bodyText.length).toBeGreaterThan(0);
  });

  it("preserves quoted correspondence", async () => {
    const raw = `From: quoted@example.com
To: recipient@example.com
Subject: Re: Previous Discussion
Date: Mon, 1 Jan 2024 00:00:00 +0000
Message-ID: <test9@example.com>
Content-Type: text/plain

Thanks for your email.

On Dec 31, 2023, someone wrote:
> This is the quoted text from the original message.
> It should be preserved.

Best regards,
Sender
`;
    const parsed = await parseMimeEmail(raw);
    expect(parsed.bodyText).toContain("Thanks for your email");
    expect(parsed.bodyText).toContain("quoted text from the original message");
    expect(parsed.bodyText).toContain("Best regards");
  });

  it("decodes the COMPLETE base64 body before truncating the output — not the other way around", async () => {
    // Regression guard for the repair failure: the bug was truncating raw
    // source and only then decoding the fragment, which can corrupt
    // content near the cut point. Build a body whose full decoded text is
    // longer than the 50,000-char output cap, with a readable marker right
    // at the edge of that cap and another well past it.
    const prefix = "x".repeat(49_900);
    const edgeMarker = "EDGE-MARKER-INTACT";
    const tailMarker = "TAIL-MARKER-BEYOND-CAP";
    const decodedFull = prefix + edgeMarker + "y".repeat(5_000) + tailMarker;
    const raw = `From: longsender@example.com
To: recipient@example.com
Subject: Long Body Test
Date: Mon, 1 Jan 2024 00:00:00 +0000
Message-ID: <test-long@example.com>
Content-Type: text/plain; charset="UTF-8"
Content-Transfer-Encoding: base64

${Buffer.from(decodedFull, "utf8").toString("base64")}
`;
    const parsed = await parseMimeEmail(raw);
    expect(parsed.bodyText.length).toBe(50_000); // output IS capped
    expect(parsed.bodyText).toContain(edgeMarker); // content right up to the cap decoded correctly
    expect(parsed.bodyText).not.toContain(tailMarker); // only the OUTPUT was cut, not the input mid-decode
  });
});
