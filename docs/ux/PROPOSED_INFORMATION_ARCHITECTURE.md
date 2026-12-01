# Proposed Information Architecture — AI Sales OS

Based on the real navigation found in `UX_UI_AUDIT.md` (not the audit spec's assumed list). Current state verified by screenshot; proposed state is a recommendation only — **not implemented**.

## Current navigation (verified against `src/components/app-shell.tsx`'s `NAV` array — not just screenshots; an earlier draft of this document under-counted it because the sidebar is taller than one screenshot viewport)

```
AI SALES
├─ [Workspace switcher: Huanda Shop ▾]  +Add business
│
├─ Workspace
│   ├─ Dashboard
│   ├─ Inbox
│   ├─ Sent
│   ├─ Campaigns
│   ├─ Companies
│   ├─ Contacts
│   ├─ Pipeline
│   └─ Review Queue
│
├─ Intelligence
│   ├─ Targeting        (route /segments — page itself is headed "ICP Segments")
│   ├─ Discovery
│   ├─ Signals
│   ├─ Awards
│   ├─ Matching
│   ├─ Procurement
│   └─ Sources
│
├─ Setup
│   ├─ Project Scope    (route /settings/businesses — page headed "Business Management")
│   ├─ Team & Access
│   ├─ Catalog Links
│   ├─ Mailboxes & Domains
│   ├─ Sending Schedule
│   ├─ Integrations     (route /settings/providers — page headed "Providers & Budget")
│   ├─ Suppression List
│   └─ Channels          ← already exists as a disabled placeholder (`soon: true`
│                           in the source) — not built yet, but the team already
│                           reserved this exact spot for multi-channel config
│
└─ Management
    ├─ Analytics
    └─ Settings          (route /settings — a hub page, screenshot confirms it renders)
```

24 real items + 1 disabled placeholder, already organized into 4 named groups — better-organized than the audit spec assumed, but still a lot for one operator to scan, and the group names (especially "Intelligence" and "Setup") don't fully predict what's inside them without already knowing the app.

## Proposed navigation

The spec's own sketch (Overview / Prospects / Companies / Contacts / Campaigns / Inbox / Pipeline / Intelligence / Reports / Integrations / Settings) is a reasonable *starting* shape, adjusted here against what the app actually has:

```
AI SALES
├─ [Workspace switcher]
│
├─ Overview          (= current Dashboard, unchanged — it already works well)
│
├─ Prospects         (NEW hub — consolidates the discovery→qualification funnel,
│   │                  which is currently split across 2 different nav groups)
│   ├─ Companies      (current)
│   ├─ Contacts       (current)
│   ├─ Discovery      (current, moved from "Intelligence")
│   ├─ Targeting      (current, moved from "Intelligence" — this is ICP/segment
│   │                  definition, i.e. "who to look for," which belongs with
│   │                  discovery, not with signals/awards)
│   ├─ Segments       (current, currently has no visible nav entry point)
│   └─ Review Queue   (current — the human-approval gate for the above)
│
├─ Campaigns          (current, unchanged)
│   └─ Schedule       (current, currently has no visible nav entry point —
│                       logically a campaigns sub-concern, not its own top item)
│
├─ Inbox              (current, unchanged — already a good unified-conversation
│                       screen; this is also where a future WhatsApp channel
│                       should land as a channel filter/indicator, NOT a
│                       separate "WhatsApp Inbox" screen — see note below)
│   └─ Sent           (current, as a sub-view/tab of Inbox rather than a
│                       separate top-level item — "sent" is just one filter
│                       state of the same conversation data)
│
├─ Pipeline           (current, unchanged — rename candidate: "CRM" if the
│                       user wants it to read as the commercial system of
│                       record rather than only "opportunities in progress")
│   └─ Matching       (current "Supplier Matching" — feeds pipeline/RFQ work,
│                       belongs here rather than under generic "Intelligence")
│
├─ Intelligence       (NARROWED — keeps only genuinely exploratory/signal
│   │                  data, not the core qualification workflow)
│   ├─ Signals        (current)
│   ├─ Awards         (current)
│   ├─ Procurement    (current)
│   └─ Sources        (current — "where records came from," a natural
│                       companion to the above, not to company/contact mgmt)
│
├─ Reports            (= current Analytics, renamed to match the spec's own
│                       more businesslike label — "Analytics" reads as an
│                       engineering word, "Reports" reads as a business one)
│
├─ Integrations       (NEW hub — pulls Mailboxes & Domains and Suppression
│                       out of "Settings," since these are operational
│                       connection/compliance concerns, not business config)
│   ├─ Mailboxes & Domains  (current, moved from Settings)
│   └─ Suppression List     (current, moved from Settings)
│
└─ Settings           (NARROWED — business config only, matching the
    ├─ Business Management    (current)
    ├─ Catalog Links           (current)
    ├─ Team & Access           (current)
    └─ Providers & Budget      (current — kept here since it's genuinely
                                 budget/business config, but see
                                 REDESIGN_WIREFRAMES.md for simplifying the
                                 page itself; moving it won't fix its density)
```

**Net effect:** 15 flat top-level items → 8 top-level items, each a short, named hub. Nothing is deleted; every current screen still exists, just grouped by what a salesperson is actually trying to do (find people → talk to them → track the deal → see how it's going → configure the tool), rather than by which internal subsystem built it.

## Where WhatsApp fits (Part 7 overlap, UI-relevant slice only)

The spec is explicit that email and WhatsApp must share one customer identity, one conversation history, one suppression list, one pipeline. The UI implication of that: **WhatsApp must NOT get its own top-level "WhatsApp Inbox" or "WhatsApp Pipeline" screen.** Helpfully, the team already reserved a slot for exactly this — the "Channels" item sitting disabled (`soon: true`) in the Setup group right now. The recommendation is to use that reserved slot as the **connection/config** surface (connect a WhatsApp Business account, manage templates, see delivery status) while keeping actual conversations unified:
- A small channel icon/badge per conversation row in the existing Inbox list (the same list, not a second list).
- A channel filter alongside the existing campaign filter and Open/Archived toggle.
- Campaign builder gets a channel selector (Email / WhatsApp / both) at creation time, rather than a separate "WhatsApp Campaigns" section.
- Suppression stays one list, with a channel column, not two separate suppression systems.

This is a UI-architecture recommendation only; the backend/webhook/consent side of WhatsApp is out of this document's scope (see the backend-audit stream's findings).

## Confirm before implementing

1. Whether to actually rename "Targeting"→"ICP Segments" (or the reverse), "Integrations"→"Providers & Budget" (or the reverse), and "Project Scope"→"Business Management" (or the reverse) — each pair is a real naming disagreement between the nav and the page itself (see `UX_UI_AUDIT.md` finding 6); picking the winning name per pair is a product decision, not something to guess at.
2. Whether "Pipeline" should actually be renamed "CRM" or left as-is — a naming/positioning choice for the user, not something to decide unilaterally.
3. Whether "Intelligence" and "Setup" are the group names the user actually wants kept, narrowed, or relabeled as part of the consolidation above — this document proposes new groupings but defers final naming to the user.
