# Redesign Wireframes — AI Sales OS

Lightweight structural sketches (not visual mockups) for the screens most worth changing, based on real findings in `UX_UI_AUDIT.md`. None of this has been implemented — wireframes only, for the user to react to before any code changes.

## 1. Settings → Providers & Budget (the biggest finding)

**Before** (verified, `docs/ux/screenshots/settings-providers.png`): one long page, ~20 provider rows each with 4 live controls (Enabled / Daily cap / Monthly cap / Priority), grouped only by section heading, no collapse, 4387px tall.

```
Before:
┌─────────────────────────────────────┐
│ Providers & Budget                   │
│ [Budget card]  [Contact enrichment]  │
├─────────────────────────────────────┤
│ Finding companies                    │
│  CSV import         [✓][  ][  ][10] [Save] │
│  eTenders SA         [✓][  ][  ][15] [Save] │
│  PPIP Kenya          [✓][  ][  ][16] [Save] │
│  ... (8 more rows, same shape) ...   │
├─────────────────────────────────────┤
│ Finding contacts                     │
│  Website team pages  [✓][  ][  ][10] [Save] │
│  Google CSE contacts [✓][  ][  ][40] [Save] │
│  Hunter.io (paid)     [ ][  ][  ][50] [Save] │
│  Email pattern gen   [✓][  ][  ][90] [Save] │
├─────────────────────────────────────┤
│ Verifying emails                     │
│  Free verification   [✓][  ][  ][10] [Save] │
│  Hunter.io verifier   [ ][  ][  ][50] [Save] │
├─────────────────────────────────────┤
│ Recent provider activity             │
└─────────────────────────────────────┘
```

**Proposed after:** same data, same controls (nothing removed — this is a layout/disclosure change, not a feature change), collapsed by default to one line per provider, with the detailed caps/priority controls behind an expand:

```
After:
┌─────────────────────────────────────┐
│ Providers & Budget                   │
│ [Budget card]  [Contact enrichment]  │
├─────────────────────────────────────┤
│ ▾ Finding companies        (11 on)   │
│   ✓ CSV import                    ⚙ │
│   ✓ eTenders SA (National Treasury)⚙ │
│   ✓ PPIP Kenya                    ⚙ │
│   ... one line per provider ...      │
├─────────────────────────────────────┤
│ ▸ Finding contacts          (3 on)   │  ← collapsed by default
├─────────────────────────────────────┤
│ ▸ Verifying emails          (1 on)   │  ← collapsed by default
├─────────────────────────────────────┤
│ Recent provider activity             │
└─────────────────────────────────────┘

Clicking ⚙ on any row expands just that row's Daily cap /
Monthly cap / Priority / Save controls inline — same fields,
same save action, just not all 20 rows' worth of fields visible
by default.
```

**Rationale:** the page already has good grouping (section headings); the fix is progressive disclosure, not restructuring. A business owner scanning "what's turned on" sees that in one glance per section; someone who actually needs to tune a daily cap still gets to the exact same control, one click deeper. No backend change required — this is pure client-side disclosure state.

## 2. Sidebar navigation (ties to `PROPOSED_INFORMATION_ARCHITECTURE.md`)

**Before:** 4 groups (Workspace/Intelligence/Setup/Management), 24 items + 1 placeholder, all expanded simultaneously, every item always visible regardless of relevance to the current task.

**After (sketch):**

```
AI SALES
[Workspace: Huanda Shop ▾]

▸ Overview
▾ Prospects          (expanded — this is "home base" for most work)
    Companies
    Contacts
    Discovery
    Targeting
    Review Queue
▸ Campaigns
▸ Inbox
▸ Pipeline
▸ Intelligence        (Signals / Awards / Procurement / Sources)
▸ Reports
▸ Integrations
▸ Settings
```

**Rationale:** collapsible groups, one expanded by default based on where the user actually is (e.g. landing on a Prospects-hub page auto-expands "Prospects," not all 4 groups at once). Reduces constant visual height of the sidebar without removing any destination. This is the highest-effort item in this document (touches shared layout component, needs the user to sign off on final names per `PROPOSED_INFORMATION_ARCHITECTURE.md`'s open questions first) — sequence it after the naming decisions, not before.

## 3. Inbox/Sent breadcrumb + title (small, cheap, do first)

**Before:** breadcrumb reads "Home › AI Sales" on both Inbox and Sent (root cause: two missing entries in `app-shell.tsx`'s `TITLES` array, see audit finding 5).

**After:** "Home › Inbox" / "Home › Sent", matching every other screen. This is a 2-line code fix once prioritized — no wireframe needed, flagging it here only so it's not lost in the bigger items above.

## 4. Future "Channels" screen (Setup group, currently `soon: true`) — forward-looking sketch for Part 7

Not a current-state redesign — this slot doesn't have a built page yet. Sketched here only so the UX and backend streams agree on shape before anyone builds it:

```
┌─────────────────────────────────────┐
│ Channels                             │
├─────────────────────────────────────┤
│ Email                        ✓ Active│
│  amber@huanda.shop · jama@soleyb2b.com│
│                                       │
│ WhatsApp Business             Connect│
│  Not connected yet.                  │
│  Requires: Meta Business verification,│
│  a phone number, template approval.  │
│  [Connect WhatsApp Business →]       │
└─────────────────────────────────────┘
```

**Rationale:** one settings surface per channel, each showing connection status and what's needed to activate it — consistent with how a business owner already thinks about "which ways can I reach customers," rather than a technical webhook-config screen. The actual Meta API integration work is out of scope here (backend-audit stream).
