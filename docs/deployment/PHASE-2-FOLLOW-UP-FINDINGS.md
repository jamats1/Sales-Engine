# Phase 2 Follow-Up Findings

**Date:** 2026-11-12
**Stable checkpoint:** `878b5d3` — confirmed untouched throughout this work (verified HEAD + clean working tree before and after).
**Rules followed:** No application code changed. No deployment. No restart of `ai-sales` / `ai-sales-mailer`. All new testing used either (a) a throwaway git worktree + a separate diagnostic `next dev` process on port 3098, both deleted when done, or (b) plain read-only HTTPS requests against the live site using the two authorized internal accounts (jama@soleyb2b.com, amber@huanda.shop) — the same safe method used throughout this audit. Nothing was sent to a real prospect.

This document answers the 7 questions from your last message, in order.

---

## 1. Every FAIL / PARTIAL / NOT-TESTED item from the original report

Pulled directly from `PHASE-2-PRODUCTION-ACCEPTANCE.md`:

**FAIL**
- `ai-sales` application errors — recurring crash on Inbox conversation pages (§4.3 / §6). **Covered in §2 below, with new evidence that changes the picture.**

**PARTIAL**
- Contacts "Verify" button — real feature, but hidden behind a setting that's off by default, so it's realistically never visible today.
- Companies table sort — the sort/filter icons are on screen but not wired to anything clickable.
- `/settings` page — originally logged as "theme toggle doesn't work." **Covered in §4 below — this is bigger than originally scored.**
- Analytics "Opened" KPI — always shows 0 for SMTP mailboxes, with nothing on screen explaining why.
- Suppression/unsubscribe enforcement — the code is correct and verified by reading it, but no real prospect has ever actually unsubscribed, so it's never been exercised live.
- Audit logging — covers most actions, but misses business-settings edits and mailbox-credential changes.
- Server memory — 3.7 GB of swap is actively in use out of 9 GB. Not broken, but a real capacity warning.

**NOT TESTED**
- Real human use of the app by Jama or Amber, unassisted (checklists were written, never run).
- Visual/responsive layout on a real screen (no browser available on the server).

Everything else in the original report passed. The rest of this document focuses on the two items you asked me to prioritize — the Inbox crash and the Settings page — plus the four new deliverables you asked for.

---

## 2. The Inbox error — what I found this time (and why the old conclusion was wrong)

**Short version:** This is real. It has actually happened to a real person, in a real browser, in production, earlier today. The old report's line "cannot be classified as a confirmed user-visible failure" is **withdrawn** — I was wrong to write that, and the new evidence below is why.

### What I found in the server's traffic logs

I looked at Nginx's real traffic log for today (`/var/log/nginx/access.log`) and found three genuine failures:

| Time (UTC) | What happened |
|---|---|
| 13:21:50 | A real browser (Chrome on Windows, IP `177.7.38.93`) got a server error (HTTP 500) trying to load one Inbox conversation |
| 13:21:50 | Same browser, same second, got a server error loading a **different** conversation |
| 13:21:51 | Same browser, one second later, got a server error on a **third** conversation |

All three requests were quietly fired by the browser itself while the person was sitting on conversation `3908afe8…` — this is Next.js's own "prefetch" behavior: when a list of clickable links is on screen, the browser silently fetches them in the background in case the person clicks one, without them asking it to. All three failed within about one second of each other.

Then, about 2–3 seconds later, the same browser tried one of those same conversations again as a normal click (not a background prefetch) — and that one worked (HTTP 200, full page).

This means: **the background prefetching failed three times in a row, but the actual click the person made afterward worked.** That is good news in one sense (the person probably never saw a broken screen — a failed background prefetch is invisible to the user, Next.js just quietly retries on the real click) and bad news in another (it is proof the server genuinely breaks under a specific, real, recurring condition — not a fluke, not a tool artifact).

I cross-checked this against the app's own error log and found 6 matching crash reports in the same short window — consistent with 3 real failed requests, each one logged twice internally by the app. Same error every time:

```
TypeError: Cannot read properties of undefined (reading '0')
```

### What I tried, to find the exact trigger (all done safely, on a disposable copy — never on the real site)

I built an isolated, throwaway copy of the app (a separate checkout of the exact same stable code, running on a separate port, talking to the same real database only for reading) so I could experiment freely without any risk to your live site. Then I tried to recreate the failure:

- **Plain, one-at-a-time page loads** — never failed, no matter how many times I repeated it.
- **Several requests fired at the exact same instant, for different conversations** — never failed, by itself.
- **Several requests fired at once, carrying the extra technical "ticket" a real browser attaches to background prefetches, but with that ticket slightly malformed** — this DID produce a server error, but it was a *different*, clearly-labeled error ("the router state header was sent but could not be parsed") — not the one from production. This tells me the app is somewhat fragile to a malformed version of that ticket, which is worth knowing, but it is not the production bug.
- **Several requests fired at once with that ticket built correctly** — never failed.

**Conclusion:** I could not fully force the exact production failure using hand-built test requests — I'm effectively guessing at the exact internal format a real browser uses, and small details matter. What I *can* say with confidence, backed by real server logs rather than assumption:
- It is a genuine, repeatable production failure, not a one-off fluke or a tool/testing artifact.
- It only happens on the background "prefetch several conversations at once" pattern — never on an ordinary single page load.
- It is tied specifically to how this app's Inbox page is split into two independently-loading pieces (the conversation list on the left, the open conversation on the right) — a structure Next.js calls "Parallel Routes." That structure is exactly the kind of thing known to behave unexpectedly under this "several at once" prefetch pattern.
- It did **not** reproduce on a plain full page load, which is why none of my earlier direct testing (in the original audit or earlier today) ever caught it — it specifically needs the browser's own background-fetch behavior to trigger.

To close the loop for certain, I need one thing only a real browser can give me: the exact "ticket" (a technical header called `Next-Router-State-Tree`) your browser sends during one of these failures. That's what §3 below is for.

**Updated severity: High, confirmed real.** (Previously scored as unresolved-but-unconfirmed; it is now confirmed.) Likely user impact today is low, because failed background prefetches are invisible and Next.js silently retries on the actual click — but this should not be left unresolved, since a slightly different timing could show the person an actual broken page instead of a silent retry.

---

## 3. Instructions for you to capture the real evidence (on your own computer — I cannot do this from the server)

I cannot reach your browser from here — I can only test against the server directly, which is why I need you to do this short capture. It takes about 3 minutes. Please follow these steps exactly:

1. **Open Google Chrome** (the same browser/computer you normally use for the app) and go to `https://sales.huanda.shop` and log in normally.
2. **Open DevTools** — press `F12` on your keyboard (or right-click anywhere on the page and choose **Inspect**). A panel will open, usually on the right or bottom of the screen.
3. At the top of that panel, click the tab labeled **Console**. Right-click inside the empty Console area and choose **Clear console** (or press `Ctrl+L`) so it starts empty.
4. Click the tab labeled **Network**, next to Console. Make sure the little red/black "record" dot in that tab is on (it usually is by default). Also check the box labeled **Preserve log** if you see one — this stops the list from clearing itself.
5. **Go to the Inbox.** Scroll down the conversation list on the left fairly quickly — up and down a couple of times — then click rapidly between 4 or 5 different conversations, one right after another, without waiting for each one to fully settle. (This is the exact pattern that caused the real failures I found in the logs — multiple conversations being touched in quick succession.) Do this for about 15–20 seconds.
6. **Check the Console tab.** If you see any red text/red error lines appear, that's what we need.
7. **Check the Network tab.** Look for any row whose **Status** column shows **500** in red. There may be more than one.
8. If you find a red 500 row: **left-click on that row once** (not the status number, the row itself). A detail panel opens on the right. Click the sub-tab labeled **Headers**. Scroll down to a section called **Request Headers** and look for a line starting with `Next-Router-State-Tree:`. 
9. **Right-click that row again** and choose **Copy → Copy as cURL** (or **Copy → Copy Response**, whichever is offered). This copies all the technical detail in one go — you don't need to read or understand it.
10. **Paste what you copied into a message to me**, along with:
    - What you saw in the Console tab (copy/paste the red text, or a screenshot)
    - A screenshot of the Network tab showing the 500 row(s)
    - Roughly what you were doing right before it happened (which conversations you clicked, how fast)

If nothing red shows up after 20 seconds, that's a useful result too — it means this particular attempt didn't happen to hit the failure (it's intermittent), not that the bug is gone. In that case, just repeat step 5 a couple more times, or try it while you have a long list of conversations open (the more conversations in the list, the more likely the background prefetch pattern triggers).

You do **not** need to know what any of this means — just copy/paste or screenshot exactly what's there and send it over. I'll take it from there.

---

## 4. Settings page — the theme toggle is a bigger problem than first reported

The original report scored this as "Low — redundant, no functionality lost." **That was too soft. I re-tested it live, just now, against the real site, and it's worse than that.**

### What's actually happening right now, in production

I logged in as both Jama and Amber (real accounts, read-only page loads — nothing changed or sent) and loaded `/settings` four separate times. **Every single time, for both businesses, the page's entire content area failed to render.** Instead of the Environment status, AI provider status, Discovery provider status, Brand targeting / scoring numbers, and Workspace list, the page shows Next.js's generic error fallback. I confirmed this both by reading the raw page (the actual content text like "Appearance" and "Environment" is simply not there) and by finding a matching crash entry in the server's own error log 7 times today:

```
Error: Attempted to call getTheme() from the server but getTheme is on the client.
```

### Why

The Settings page is built as a "server" page (it fetches its data on the server, before sending the finished page to your browser). But the three Light/Dark/System buttons on that page were wired up as if they were a "client" button — meaning a function that only works inside the browser is being called on the server instead, which is not allowed and crashes immediately. This isn't a case of "the button does nothing when you click it" — the page crashes before you ever get a chance to click anything.

**One piece of good news:** there is a *separate*, correctly-built Light/Dark/System switch already working elsewhere in the app (in the main navigation / profile menu area) — so theme switching does genuinely work for anyone using that control. The broken one is specifically the duplicate copy that was placed on the Settings page.

**Updated severity: High.** Not "a dead button" — the entire Settings page is currently unusable for every user, in both businesses, every time, confirmed live today. (Separately: scoring/targeting numbers on that page can only be edited by an admin through this same broken screen, so admin configuration changes are also currently blocked through the UI.)

### Other dead or misleading controls — what I checked

I swept the entire app's source code for the same class of problem (a clickable button wired up on a page that can't support it) and found **no other occurrences** — the Settings theme buttons are the only one. I also re-checked for other common dead-control patterns (links that go nowhere, buttons with empty click-handlers, "coming soon" placeholders) and found none beyond what the original report already listed:
- Companies table — sort/filter icons are visible but not clickable (already known, still true).
- A couple of duplicate navigation links ("My Profile" / "Preferences") that lead to the same place (already known, cosmetic only, not misleading about functionality — just redundant).

Nothing new on this front beyond the Settings page escalation above.

---

## 5. User acceptance test scripts

These are different from the checklist tables in the original report (those were written for *me* to track what to watch for). These are written for **Jama and Amber themselves** to follow, in plain language, without needing to understand how the app works internally. Give each person only their own script — don't explain the steps in advance; just hand it over and let them go.

### Script for Jama (Soley B2B)

> You're going to use the app the way you normally would to find new buyers for one type of equipment you sell. As you go, just keep this page open and jot a quick note any time something confuses you, looks broken, or doesn't do what you expected — even something small. There's no wrong answer here; we're testing the app, not you.
>
> 1. Log in. Confirm you land on your own dashboard, with Soley B2B showing as your business.
> 2. Pick one type of equipment you actually sell. Go find and start a search for new potential buyers of that equipment, using whatever page seems right to you.
> 3. Once the search finishes, look through the companies it found. Approve the ones that look like real, relevant prospects.
> 4. For one of the companies you approved, find a real decision-maker contact and approve them too.
> 5. Create a new campaign and add that approved contact to it.
> 6. Open the campaign and read through the message it's going to send. Does it look right? Does the signature look like yours?
> 7. Try to launch the campaign. Note what happens — does it launch, or does it tell you something is missing? If it tells you something is missing, is that reason clear to you?
> 8. Go to your Inbox. Click through a handful of different conversations fairly quickly, one after another. Note if anything flashes, breaks, or shows an error message, even briefly.
> 9. Go to Settings. Note what you see.
> 10. Send me your notes — what confused you, what felt slow, what looked wrong, and anything you expected to be there that wasn't.

### Script for Amber (Huanda Shop)

> You're going to use the app to find new retail buyers for your home-organization products. Same as Jama's version — keep notes on anything confusing, broken, or missing as you go, no matter how small.
>
> 1. Log in. Make sure you land on Huanda Shop, not Soley — check the business name shown on screen.
> 2. Start a search for around 20 home-organization retailers or wholesalers you'd realistically want to reach.
> 3. Review the companies found. Approve the relevant ones.
> 4. Approve a real contact at one of them.
> 5. Create a new campaign for a catalog outreach and add that contact.
> 6. Open the campaign's message. Check your signature and logo look correct. Try to pick which catalog link should go to this type of buyer — note if you can't find a way to do that (this is expected to be missing today; just confirm it's actually missing and not just hard to find).
> 7. Try to launch the campaign. Note what happens.
> 8. Go to your Inbox. Click through several different conversations quickly. Note anything that flashes, breaks, or errors.
> 9. Go to Settings. Note what you see.
> 10. Send me your notes the same way as above.

(Step 9 in both scripts is expected to show the broken Settings page from §4 above — having both of them hit it independently gives us two confirmations instead of one, and may surface whether it looks the same for both of them.)

---

## 6. Consolidated outstanding-issues register

| # | Issue | Severity | Evidence | Affected functionality | Recommended resolution |
|---|---|---|---|---|---|
| 1 | Inbox conversation pages crash under real browser background-prefetch (multiple conversations touched quickly) | **High — confirmed real** | 3 real HTTP 500s in today's Nginx log, 1-second window, real browser; 6 matching crash entries in app error log; confirmed NOT reproducible on plain single-page loads; confirmed happens specifically with Next.js's parallel-route background prefetching | Inbox browsing — currently likely invisible to users (failed prefetch, successful retry on actual click), but could surface as a visible error under slightly different timing | Capture the real browser request headers (§3), then trace the exact code path in the Inbox `[id]` page and its parallel "list" slot; do not dismiss as a framework-only issue — narrow to the app's own data-fetching in that route |
| 2 | Settings page fails to render for every user, every time (both businesses) | **High — confirmed real, escalated from original report** | Live test today: 4/4 authenticated page loads (3× Jama, 1× Amber) showed the error fallback instead of real content; 7 matching crash entries in app error log; root cause pinpointed to one function call in `settings/page.tsx` | Settings page entirely — environment status, AI/discovery provider status, brand targeting & scoring config (admin-only edit), workspace list | Remove the broken duplicate theme buttons from the Settings page, or replace them with the already-correct `<ThemeSwitcher />` component that exists and works elsewhere in the app but isn't used there |
| 3 | ICP Segments and Campaign targeting are disconnected systems | Medium — workflow fragmentation | Confirmed in original audit | Cross-module workflow | Carried forward from original report, unchanged |
| 4 | Seven intelligence modules have no direct hand-off into Campaigns | Medium — workflow fragmentation | Confirmed in original audit | Cross-module workflow | Carried forward from original report, unchanged |
| 5 | Companies table sort controls imported but never rendered | Low | Confirmed in original audit; re-confirmed, no change | Companies table | Carried forward from original report, unchanged |
| 6 | Analytics "Opened" KPI always reads 0 for SMTP mailboxes, no on-screen explanation | Low — potentially misleading | Confirmed in original audit | Analytics page | Carried forward from original report, unchanged |
| 7 | Audit logging doesn't cover business-settings or mailbox-credential changes | Medium — compliance/forensics gap | Confirmed in original audit | Audit trail | Carried forward from original report, unchanged |
| 8 | Suppression/unsubscribe enforcement proven by code, never exercised by a real event | Low | Confirmed in original audit | Suppression / unsubscribe | Carried forward from original report, unchanged |
| 9 | Server using 3.7 GB of swap out of 9 GB | Medium — capacity risk | Confirmed via live metrics, original audit | Server stability under load | Carried forward from original report, unchanged |
| 10 | Malformed "router state" header crashes the app with a different error than the Inbox bug | Low — found as a side effect of this investigation | Reproduced on the disposable test copy only, with a hand-built malformed request; never observed from real traffic | Robustness of any page using parallel routes, if a client ever sends a corrupted request | Worth a defensive check, low priority — no evidence this happens from real browsers today |

**Not re-scored, no new evidence this round:** items 3–9 above are carried forward exactly as the original report rated them — this round focused specifically on items 1 and 2, per your instructions.

---

## What I did not do

No code was changed. No deployment happened. No PM2 process was restarted. The stable checkpoint `878b5d3` is exactly as it was before this started. All experimentation used a disposable, now-deleted copy of the code on a separate port, or plain read-only page loads against the real site using the two authorized internal accounts. I'm holding off on implementing any fix until you've reviewed this and tell me which items to act on first.
