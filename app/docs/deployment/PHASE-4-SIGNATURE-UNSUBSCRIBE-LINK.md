# Phase 4 — Clickable unsubscribe link + Jama's text-only signature

**Date:** 2026-11-15
**Branch:** `feature/phase4-signature-unsubscribe-link`
**Status: DEPLOYED and verified, 2026-11-15.** No migration needed. `ai-sales` restarted (100→101, new pid 1782278); `ai-sales-mailer` restarted (16→17, new pid 1782373, 65s kill-timeout, needed since it's the process that actually composes and sends campaign emails). HTTP 200, BUILD_ID confirmed, mailer's own log showed a clean `[email-worker] stopped` / `[email-worker] started` cycle with no errors. The four unrelated PM2 processes were untouched.

## What was asked

User, verbatim: "is unsubscribe button really necessary if necessary can we just have an embedded hyperlink instead of the dirty long link address and on soley b2b lets have text signature and remove the picture for professional look."

## Is the unsubscribe link necessary?

Yes — this is required for this kind of commercial outreach email (US CAN-SPAM and similar rules elsewhere require a working opt-out mechanism), so it stays. The real complaint was how it looked: it was raw placeholder text (`{{unsubscribe_url}}`) that a campaign's own template substituted with the long, ugly tracking URL, shown as plain escaped text — not a clickable link — in the HTML email.

## What changed

**Unsubscribe link.** `{{unsubscribe_url}}` inside a campaign step's message now renders, in the HTML version of the email only, as a real clickable "Unsubscribe" link instead of the raw URL as visible text:
- `personalize()` (`src/server/email/guards.ts`) takes an optional override so the HTML build path can substitute a safe placeholder token instead of the real URL.
- `buildOutboundHtml()` (`src/server/email/signatures.ts`) swaps that token for a real `<a href="...">Unsubscribe</a>` tag *after* the rest of the sender's text has already been HTML-escaped — so the link is real markup, never raw escaped text, and nothing else the sender typed skips escaping.
- The plain-text part of the email (`buildOutboundText`) is unchanged — plain text has no concept of a hyperlink distinct from its own visible text, so it still shows the real URL as text there. Every mail client renders a plain-text URL as tappable regardless.
- The campaign's stored record of what was sent (shown in the app's own Sent/Inbox view) also still shows the real raw URL — unaffected, that's an internal reference view, not the delivered email.

**Jama's (Soley's) signature.** Replaced with plain, professional text carrying the exact same information (name, title, email, website, phone, office address) — no portrait, no logo, no icon images. Amber's (Huanda's) signature is untouched; this was asked for Soley only. Bonus: an email signature built almost entirely from remote images is a classic spam-filter signal and can render broken for any recipient whose mail client blocks remote images by default — the plain-text version avoids both.

## Testing

- `tests/unit/signatures.test.ts`: rewrote the one test that explicitly checked for Jama's portrait/logo image URLs (now correctly asserts no `<img>` tags at all in Jama's signature, and that Amber's signature keeps its images untouched); added 4 new tests proving the token round-trip (`personalize()` override → safe token survives escaping → `buildOutboundHtml` turns it into a real anchor with a properly-escaped `href`, never visible as raw text) and that ordinary HTML-escaping of sender-typed text is unaffected.
- Full suite: 418/418 passing. `npm run typecheck` and `npm run build` both clean.
- Rendered a real campaign email end-to-end with the actual production functions (`personalize` → `buildOutboundHtml` with `getSignatureForMailbox("jama@soleyb2b.com")`) and screenshotted it: the unsubscribe line shows a clean underlined "Unsubscribe" link, and the signature below it is plain text only — no pictures.

## Deployment note for when approved

Touches `src/server/email/guards.ts`, `send.ts`, `signatures.ts` — read by both the web app and `ai-sales-mailer` (the background sender). **Requires restarting `ai-sales-mailer`** (with its usual `--kill-timeout 65000`) for already-queued/in-flight campaign sends to pick up the new signature and link formatting; `ai-sales` (web) restart is for consistency, not strictly required since no page UI changed. No schema/migration change.
