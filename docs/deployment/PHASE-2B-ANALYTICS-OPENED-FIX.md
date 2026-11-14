# Phase 2B — Analytics KPI Accuracy Fix (for your approval)

**Date:** 2026-11-12
**Branch:** `fix/analytics-opened-kpi-caveat`, commit `4a3b622` (on top of `af48679`), created from production state `ad849f6`
**Status: NOT DEPLOYED.** This is a proposal only. Production is untouched — still running `ad849f6`, `ai-sales` was not restarted, nothing was built or tested in the live-serving directory. All work happened in an isolated git worktree.

This revises the earlier draft of this report, which fixed only "Opened" and flagged Delivered/Bounces/Complaints as "related, not addressed." Per your instruction, those three have now been individually investigated and fixed in the same change.

---

## 1. Opened: numeric display corrected

Changed from "0" to "—" with a "Not tracked yet" caption, as asked — not just a caption added next to a zero. Evidence unchanged from the original investigation: `extractEvent()` in `src/app/api/email/webhooks/[provider]/route.ts` never maps an "opened" event for any of the four supported webhook providers, SMTP has no webhook path at all, and there is no tracking-pixel mechanism anywhere in the codebase. Both real mailboxes (`jama@soleyb2b.com`, `amber@huanda.shop`) are `provider: "smtp"`.

---

## 2. Delivered, Bounces, Complaints — investigated individually

You were right to push on this: "zero events observed" is not the same claim as "tracking is unavailable," and the first draft only established the former for these three. Here is the second claim, established for each, by tracing the actual write path rather than the observed count.

**Method:** every call to `repo.addEvent(...)` in the entire codebase was located and read. There are exactly four:

| Call site | Event type written |
|---|---|
| `src/server/email/send.ts:137` | `"sent"` — after a campaign message is accepted by the SMTP/API adapter |
| `src/server/email-actions.ts:371` | `"sent"` — after a manual send |
| `src/server/email/send.ts:161` | `"failed"` — on a send error |
| `src/server/email/sync.ts:96` | `"replied"` — on every inbound message the IMAP sync ingests |

That's the complete list. No call anywhere writes `"delivered"`, `"bounced"`, or `"complaint"`.

**Delivered** — `send.ts` calls the mailbox adapter's `.send()` (for SMTP: a single SMTP transaction) and, on success, writes only `"sent"`. The SMTP protocol's "250 OK" response means "accepted for relay," not "arrived in the recipient's inbox" — and nothing downstream (no bounce-back check, no DSN parsing, no webhook) ever confirms the latter. **Verdict: not currently recordable by this app, for any provider, including SMTP.**

**Bounces** — the webhook route (`resend`/`sendgrid`/`mailgun`/`ses` only) does handle bounce payloads from those four API providers — but it calls `repo.addSuppression({..., reason: "hard_bounce", source: "<provider>_webhook"})`, writing to the **suppression table**, never `repo.addEvent(..., type: "bounced")`. That suppression mechanism is real and separately verified (Phase 2 register item 8) — but it does not feed this KPI's count, for any provider. And since both real mailboxes are SMTP, that webhook path is unreachable for them regardless. **Verdict: the underlying hard-bounce *suppression* works via API-provider webhooks; the *count* shown on this page has no writer for any provider, SMTP included.**

**Complaints** — same webhook route, same pattern: `reason: "complaint"` goes to the suppression table, never to an event. SMTP has no spam-complaint feedback-loop mechanism at all (that requires ISP postmaster tooling an API-based provider would broker, which this app doesn't yet integrate). **Verdict: not currently recordable by this app, for any provider, including SMTP.**

I also read `sync.ts` in full to check for a plausible fourth path I hadn't considered — IMAP-based bounce/NDR detection (checking for mailer-daemon auto-replies). There is none: `ingestInbound()` treats every inbound message that isn't from the mailbox's own address as a reply candidate, with no special-casing for delivery-failure notifications. (This is a separate, pre-existing observation, not something this change touches — see Limitations.)

**Conclusion:** Delivered, Bounces, and Complaints share Opened's exact structural problem — zero is not an *observed* fact about these three brands' sending, it is the *only possible value* the current code can ever produce, for any provider type, independent of whether real activity is occurring.

---

## 3. The fix

Each KPI now carries an evidence-based `tracked: true | false`, not a value-dependent heuristic:

```tsx
const kpis = [
  { label: "Emails sent", value: stats.sent, tracked: true },
  { label: "Delivered", value: stats.delivered, tracked: false, tooltip: "SMTP accepts a message for relay; nothing in this app confirms final delivery to the recipient's inbox" },
  { label: "Opened", value: stats.opened, tracked: false, tooltip: "No email provider configured for this app reports open events" },
  { label: "Replies", value: stats.replies, tracked: true },
  { label: "Bounces", value: stats.bounced, tracked: false, tooltip: "Hard-bounce suppression works via provider webhooks (resend/sendgrid/mailgun/ses only), but is recorded as a suppression entry, not an event — this count has no writer for any provider, including SMTP" },
  { label: "Complaints", value: stats.complaints, tracked: false, tooltip: "No email provider configured for this app reports spam-complaint events as a count here" },
];
```
```tsx
<div className="kpi-value mt-1.5">{k.tracked ? k.value : "—"}</div>
{!k.tracked && (
  <div className="mt-1 text-[11px] text-muted-foreground" title={k.tooltip}>
    Not tracked yet
  </div>
)}
```

"Emails sent" and "Replies" are untouched — they render their real number, whether that's 0 or something else, because they have a confirmed, evidence-based writer. No backend change anywhere; `getEmailStats` was already correct.

## Files changed

| File | What changed |
|---|---|
| `src/app/(app)/analytics/page.tsx` | `kpis` entries now carry `tracked: boolean` and (for untracked ones) a metric-specific `tooltip`. Render shows "—" + "Not tracked yet" for untracked metrics; real numbers, unconditionally, for tracked ones. |
| `tests/e2e/http.e2e.test.ts` | Replaced the single Opened-only test block with coverage for all six KPIs (see below). |
| `tests/e2e/seed-email-events.ts` | **New, test-only script.** Inserts N real `"sent"` events for one brand via `repo.addEvent`, so tests can assert on a genuinely nonzero tracked metric without a live SMTP send. Not imported by any application code. |

---

## 4. Regression coverage

Extended `tests/e2e/http.e2e.test.ts`'s existing seed step to also insert 3 real `"sent"` events for Soley only (via the new script), then verify, for both workspaces:

- **Soley** (seeded, nonzero tracked data): "Emails sent" shows the real **3**; "Replies" shows a real **0** (genuinely tracked, genuinely zero — no caption); Delivered/Opened/Bounces/Complaints all show **"—"** with no numeric "0" anywhere for those four; exactly 8 occurrences of "Not tracked yet" in the response (4 untracked metrics × the page's confirmed 2× server-HTML/RSC-hydration duplication).
- **Huanda** (no seeded events — a real, trustworthy zero on the tracked side): "Emails sent" shows a real **0**, not a dash — proving the tracked/untracked distinction is about *trackability*, not about whatever value happens to be observed. Opened still correctly shows "—" regardless of Huanda's zero activity.

**Proved these catch the defect:** reverted to the prior commit (`af48679`, where only Opened had the treatment), rebuilt, re-ran — both new tests failed exactly where Delivered/Bounces/Complaints still showed bare numbers instead of a dash. Restored the fix, rebuilt, both passed again.

**Verified beyond the fixture:** ran the fixed build against real production data (read-only, both real accounts). Real result: `Emails sent: 3`, `Replies: 9`, and `Delivered`/`Opened`/`Bounces`/`Complaints` all showing **"—"**, 8 "Not tracked yet" occurrences — matching the test fixture's logic exactly, on real data.

---

## 5. Verification results

| Check | Result |
|---|---|
| `npm run typecheck` | Clean |
| `npx vitest run` (full suite) | 328 passed, 0 failed, 55 skipped (live-Supabase-gated) |
| Live Supabase authorization & workspace-isolation tests (55 tests, `RUN_SUPABASE_TESTS=1`) | All 55 passed — unaffected, as expected (no auth/RLS code touched) |
| `next build` | Succeeds |
| Negative control (prior commit, same tests) | Both new tests fail exactly on the untreated metrics, confirming they catch the real gap |
| Live check as the real Jama account, against real Supabase | `Emails sent: 3`, `Replies: 9` shown as real numbers; Delivered/Opened/Bounces/Complaints all "—" |
| Live check as the real Amber account, against real Supabase | Identical result |

All of the above ran in an isolated git worktree (since deleted) — never in the live-serving directory.

---

## Limitations

- This is a presentation fix. It adds no new tracking infrastructure, as instructed — a tracking pixel for Opened, a bounce-webhook-to-event bridge for Bounces, and a complaint feedback-loop integration would each be real, separate projects.
- **A related observation surfaced while tracing `sync.ts`, not addressed here:** the IMAP reply-ingestion path treats *every* inbound message as a reply candidate, with no special-casing for a bounce/delivery-failure notification arriving in the mailbox. In the unlikely event SMTP ever produces a bounce that lands back in the mailbox via IMAP, today's code would misclassify it as a "reply" rather than as a bounce. This doesn't affect the fix above (nothing currently produces that scenario in observed data), and fixing it would mean changing reply-detection logic — out of scope for a display-only change. Flagging it since it came up directly in this investigation.
- Both real mailboxes are SMTP; if an API-based mailbox (`resend`/`sendgrid`/`mailgun`/`ses`) is ever added, Delivered/Bounces/Complaints would still correctly show "—" until someone separately wires those webhook events into `email_events` (not just into the suppression table) — no incorrect behavior either way.

## Rollback

Nothing is deployed. To discard this branch entirely: `git branch -D fix/analytics-opened-kpi-caveat` in the main repo. If deployed and needing to be undone: `git revert 4a3b622 af48679` (or roll back to `ad849f6`), rebuild in an isolated directory, redeploy the same way the Settings fix was.

---

## What's next

Per your instruction, I'm now moving to suppression/unsubscribe verification ahead of the Companies sort item — an unverified sending safeguard outranks a confirmed display defect. That work will use the two authorized internal mailboxes only, with no prospect emails and no changes to production suppression records, and will be reported separately before any further deployment.

Settings and process cleanup remain closed. Inbox remains investigation-only, pending your browser evidence.
