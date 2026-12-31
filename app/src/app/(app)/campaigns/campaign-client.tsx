"use client";

import { useActionState, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import {
  createCampaignAction, setCampaignStatusAction, updateCampaignConfigAction,
  saveSequenceAction, addRecipientsAction, aiDraftAction, sendNowAction,
  reviewPersonalizedEmailDraftAction,
} from "@/server/email-actions";
import type { EmailMailbox } from "@/server/email/types";
import type { PersonalizedEmailDraftItem } from "@/server/db/types";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";

export function CampaignStatusButtons({
  campaignId, status, isAdmin, outboundSendingEnabled = true,
}: { campaignId: string; status: string; isAdmin: boolean; outboundSendingEnabled?: boolean }) {
  const [pending, start] = useTransition();
  const [msg, setMsg] = useState<string | null>(null);
  if (!isAdmin) return null;
  const act = (next: string) => start(async () => {
    const r = await setCampaignStatusAction(campaignId, next);
    setMsg(r.error ? `${r.error} ${(r.reasons ?? []).join(" ")}` : null);
  });
  return (
    <div className="flex items-center justify-end gap-1.5">
      {outboundSendingEnabled && ["draft", "pending_approval", "scheduled", "paused"].includes(status) && (
        <Button size="sm" disabled={pending} onClick={() => act("active")}>Launch</Button>
      )}
      {status === "active" && <Button size="sm" variant="outline" disabled={pending} onClick={() => act("paused")}>Pause</Button>}
      {["active", "paused"].includes(status) && <Button size="sm" variant="ghost" className="text-destructive" disabled={pending} onClick={() => act("cancelled")}>Cancel</Button>}
      {msg && <span className="text-xs text-red-600">{msg}</span>}
    </div>
  );
}

export function CreateCampaignForm() {
  const router = useRouter();
  const [state, formAction, pending] = useActionState(
    async (_p: { error: string | null; id?: string }, fd: FormData) => {
      const r = await createCampaignAction({ error: null }, fd);
      if (r.id) router.push(`/campaigns/${r.id}`);
      return r;
    },
    { error: null as string | null, id: undefined as string | undefined },
  );
  return (
    <form action={formAction} className="grid gap-3 lg:grid-cols-2">

      <div className="space-y-1">
        <label className="field-label">Campaign name *</label>
        <Input name="name" required minLength={2} placeholder="Q4 machinery outreach" />
      </div>
      <div className="space-y-1">
        <label className="field-label">Product / service being promoted *</label>
        <Input name="offering" required minLength={3} placeholder="Industrial conveyors and spare parts" />
      </div>
      <div className="space-y-1">
        <label className="field-label">Target market</label>
        <Input name="targetMarket" placeholder="East Africa, mining sector" />
      </div>
      <div className="space-y-1">
        <label className="field-label">Country</label>
        <Input name="country" placeholder="KE" />
      </div>
      <div className="space-y-1">
        <label className="field-label">Industry</label>
        <Input name="industry" placeholder="Mining" />
      </div>
      <div className="space-y-1">
        <label className="field-label">Tone</label>
        <select name="tone" className="h-9 w-full rounded-md border border-input bg-background px-2 text-sm">
          <option value="professional">Professional</option>
          <option value="conversational">Conversational</option>
          <option value="executive">Executive</option>
          <option value="technical">Technical</option>
          <option value="commercial">Commercial</option>
        </select>
      </div>
      <div className="space-y-1 lg:col-span-2">
        <label className="field-label">Description</label>
        <Input name="description" placeholder="Goal, audience notes" />
      </div>
      <label className="flex items-center gap-2 text-sm lg:col-span-2">
        <input type="checkbox" name="aiEnabled" defaultChecked /> AI-personalize message drafts (uses the configured AI provider)
      </label>
      <div className="flex items-center gap-3 lg:col-span-2">
        <Button type="submit" disabled={pending}>{pending ? "Creating…" : "Create campaign"}</Button>
        {state.error && <p className="text-sm text-red-600">{state.error}</p>}
      </div>
    </form>
  );
}

export function SequenceEditor({ campaignId, initialSteps, catalogLinks }: {
  campaignId: string; initialSteps: { stepIndex: number; subject: string; body: string; delayDays: number }[];
  catalogLinks: { label: string; url: string; industryTag: string | null; isDefault: boolean }[];
}) {
  const [steps, setSteps] = useState(initialSteps.length ? initialSteps : [{ stepIndex: 0, subject: "", body: "", delayDays: 0 }]);
  const [state, setState] = useState<string | null>(null);
  const [pending, start] = useTransition();

  const update = (i: number, patch: Partial<(typeof steps)[number]>) =>
    setSteps((s) => s.map((x, j) => (j === i ? { ...x, ...patch } : x)));

  return (
    <div className="space-y-3">
      {steps.map((s, i) => (
        <div key={i} className="rounded-md border p-3">
          <div className="mb-2 flex items-center justify-between">
            <span className="text-sm font-medium">Step {i + 1}{i === 0 ? " (initial)" : ` (after ${s.delayDays} day(s))`}</span>
            {steps.length > 1 && (
              <Button variant="ghost" size="sm" onClick={() => setSteps((x) => x.filter((_, j) => j !== i))}>Remove</Button>
            )}
          </div>
          <div className="grid gap-2">
            <div className="flex gap-2">
              <Input placeholder="Subject" value={s.subject} onChange={(e) => update(i, { subject: e.target.value })} />
              {i > 0 && (
                <Input type="number" min={0} max={90} className="w-28" title="Wait days before this step"
                  value={s.delayDays} onChange={(e) => update(i, { delayDays: Number(e.target.value) })} />
              )}
            </div>
            <AiDraftButton campaignId={campaignId} stepIndex={i} onDraft={(d) => { update(i, d); if (i === 0 && !s.subject && d.subject) update(i, { subject: d.subject }); }} />
            <textarea rows={6} className="w-full rounded-md border border-input bg-background px-2 py-1 text-sm"
              placeholder={"Hi {{first_name}},\n\nI noticed {{company}} …\n\nUnsubscribe: {{unsubscribe_url}}"}
              value={s.body} onChange={(e) => update(i, { body: e.target.value })} />
            <p className="text-xs text-muted-foreground">
              Variables: {"{{first_name}} {{full_name}} {{title}} {{company}} {{industry}} {{country}} {{website}} {{unsubscribe_url}}"}
              {catalogLinks.length > 0 && " {{catalog_url}}"} — unknown variables are left untouched, never invented.
            </p>
            {catalogLinks.length > 0 && (
              <p className="text-xs text-muted-foreground">
                {"{{catalog_url}}"} picks, per recipient: {catalogLinks.map((c) => (
                  `${c.label}${c.industryTag ? ` (industry: ${c.industryTag})` : c.isDefault ? " (default)" : ""}`
                )).join(", ")} — manage in Settings → Catalog Links.
              </p>
            )}
          </div>
        </div>
      ))}
      <div className="flex items-center gap-2">
        <Button variant="outline" size="sm"
          onClick={() => setSteps((s) => [...s, { stepIndex: s.length, subject: "", body: "", delayDays: 3 }])}>
          Add follow-up step
        </Button>
        <Button size="sm" disabled={pending}
          onClick={() => start(async () => {
            const r = await saveSequenceAction(campaignId, JSON.stringify(steps.map((s, i) => ({ ...s, stepIndex: i }))));
            setState(r.error ?? "Sequence saved.");
          })}>
          {pending ? "Saving…" : "Save sequence"}
        </Button>
        {state && <span className="text-sm text-muted-foreground">{state}</span>}
      </div>
    </div>
  );
}

function AiDraftButton({ campaignId, stepIndex, onDraft }: { campaignId: string; stepIndex: number; onDraft: (d: { subject: string; body: string }) => void }) {
  const [pending, start] = useTransition();
  const [note, setNote] = useState<string | null>(null);
  return (
    <div className="flex items-center gap-2">
      <Button variant="outline" size="sm" disabled={pending}
        onClick={() => start(async () => {
          const r = await aiDraftAction({ campaignId, stepIndex });
          if (r.aiEnabled === false) setNote("AI provider not configured (AI_PROVIDER=none) — write manually or configure Kimi/DeepSeek keys.");
          else if (r.subject && r.body) { onDraft({ subject: r.subject, body: r.body }); setNote("Draft generated — review before saving."); }
          else setNote(r.error ?? "Draft generation failed.");
        })}>
        {pending ? "Generating…" : `AI draft (step ${stepIndex + 1})`}
      </Button>
      {note && <span className="text-xs text-muted-foreground">{note}</span>}
    </div>
  );
}

export function CampaignConfigForm({ campaignId, mailboxes, initial }: {
  campaignId: string;
  mailboxes: EmailMailbox[];
  initial: { mailboxIds: string[]; dailyLimit: number; timezone: string; permittedDays: number[]; windowStartHour: number; windowEndHour: number; scheduleAt: string | null };
}) {
  const [state, formAction, pending] = useActionState(async (_p: { error: string | null }, fd: FormData) => updateCampaignConfigAction(campaignId, fd), { error: null as string | null });
  const days = [
    { v: 1, l: "Mon" }, { v: 2, l: "Tue" }, { v: 3, l: "Wed" }, { v: 4, l: "Thu" },
    { v: 5, l: "Fri" }, { v: 6, l: "Sat" }, { v: 0, l: "Sun" },
  ];
  return (
    <form action={formAction} className="grid gap-3 lg:grid-cols-3">
      <div className="space-y-2 lg:col-span-3">
        <label className="field-label">Sending mailboxes</label>
        <div className="flex flex-wrap gap-3">
          {mailboxes.map((m) => (
            <label key={m.id} className="flex items-center gap-1.5 text-sm">
              <input type="checkbox" name="mailboxIds" value={m.id} defaultChecked={initial.mailboxIds.includes(m.id)}
                disabled={m.sendingStatus !== "active"} />
              {m.emailAddress}
              {m.sendingStatus !== "active" && <span className="text-xs text-amber-600">({m.sendingStatus})</span>}
            </label>
          ))}
          {!mailboxes.length && <span className="text-sm text-muted-foreground">Connect a mailbox first (Mailboxes & Domains).</span>}
        </div>
      </div>
      <div className="space-y-1">
        <label className="field-label">Campaign daily limit</label>
        <Input name="daily_limit" type="number" min={0} defaultValue={initial.dailyLimit} />
      </div>
      <div className="space-y-1">
        <label className="field-label">Timezone</label>
        <Input name="timezone" defaultValue={initial.timezone} />
      </div>
      <div className="space-y-1">
        <label className="field-label">Schedule start (optional)</label>
        <Input name="schedule_at" type="datetime-local" defaultValue={initial.scheduleAt ? initial.scheduleAt.slice(0, 16) : ""} />
      </div>
      <div className="space-y-2 lg:col-span-3">
        <label className="field-label">Sending days</label>
        <div className="flex gap-3">
          {days.map((d) => (
            <label key={d.v} className="flex items-center gap-1 text-sm">
              <input type="checkbox" name="permitted_days" value={d.v} defaultChecked={initial.permittedDays.includes(d.v)} /> {d.l}
            </label>
          ))}
        </div>
      </div>
      <div className="grid grid-cols-2 gap-2 lg:col-span-2">
        <div className="space-y-1">
          <label className="field-label">Window start (hour)</label>
          <Input name="window_start_hour" type="number" min={0} max={23} defaultValue={initial.windowStartHour} />
        </div>
        <div className="space-y-1">
          <label className="field-label">Window end (hour)</label>
          <Input name="window_end_hour" type="number" min={0} max={24} defaultValue={initial.windowEndHour} />
        </div>
      </div>
      <div className="flex items-center gap-3 lg:col-span-3">
        <Button type="submit" variant="outline" disabled={pending}>{pending ? "Saving…" : "Save sending configuration"}</Button>
        {state.error && <p className="text-sm text-red-600">{state.error}</p>}
      </div>
    </form>
  );
}

export function AddRecipients({ campaignId, approvedContacts, providerLabels }: {
  campaignId: string;
  approvedContacts: { id: string; fullName: string; email: string | null; companyName: string | null; discoveredBy: string | null }[];
  providerLabels: Record<string, string>;
}) {
  const [selected, setSelected] = useState<string[]>([]);
  const [state, setState] = useState<string | null>(null);
  const [sourceFilter, setSourceFilter] = useState("");
  const [pending, start] = useTransition();
  const sources = [...new Set(approvedContacts.map((c) => c.discoveredBy).filter((v): v is string => !!v))];
  const visibleContacts = sourceFilter ? approvedContacts.filter((c) => c.discoveredBy === sourceFilter) : approvedContacts;
  return (
    <div className="space-y-3">
      {sources.length > 0 && (
        <label className="flex items-center gap-2 text-xs text-muted-foreground">
          Found by:
          <select value={sourceFilter} onChange={(e) => setSourceFilter(e.target.value)}
            className="h-7 rounded-md border border-input bg-background px-1.5 text-xs">
            <option value="">All sources</option>
            {sources.map((s) => <option key={s} value={s}>{providerLabels[s] ?? s}</option>)}
          </select>
          <span>{visibleContacts.length} of {approvedContacts.length} shown</span>
        </label>
      )}
      <div className="max-h-56 space-y-1 overflow-y-auto rounded-md border p-2 scrollbar-thin">
        {approvedContacts.length === 0 && (
          <p className="text-sm text-muted-foreground">No approved contacts in this workspace yet — approve contacts in the Review Queue first.</p>
        )}
        {approvedContacts.length > 0 && visibleContacts.length === 0 && (
          <p className="text-sm text-muted-foreground">No approved contacts found by this source.</p>
        )}
        {visibleContacts.map((c) => (
          <label key={c.id} className="flex items-center gap-2 text-sm">
            <input type="checkbox" checked={selected.includes(c.id)} onChange={(e) =>
              setSelected((s) => (e.target.checked ? [...s, c.id] : s.filter((x) => x !== c.id)))} />
            <span className="font-medium">{c.fullName}</span>
            <span className="text-muted-foreground">{c.email ?? "no email"} · {c.companyName ?? "—"}</span>
          </label>
        ))}
      </div>
      <div className="flex items-center gap-2">
        <Button size="sm" disabled={pending || !selected.length}
          onClick={() => start(async () => {
            const r = await addRecipientsAction(campaignId, JSON.stringify(selected));
            setState(r.error ?? `Added ${r.added ?? 0} recipient(s)${r.suppressed ? `, ${r.suppressed} skipped (suppressed)` : ""}.`);
            setSelected([]);
          })}>
          {pending ? "Adding…" : `Add ${selected.length || ""} selected`.trim()}
        </Button>
        {state && <span className="text-sm text-muted-foreground">{state}</span>}
      </div>
    </div>
  );
}

export function SendNowButton({ recipientId }: { recipientId: string }) {
  const [pending, start] = useTransition();
  const [msg, setMsg] = useState<string | null>(null);
  return (
    <span className="inline-flex items-center gap-1.5">
      <Button variant="outline" size="sm" disabled={pending}
        onClick={() => start(async () => { const r = await sendNowAction(recipientId); setMsg(r.error); })}>
        {pending ? "…" : "Send now"}
      </Button>
      {msg && <span className="text-xs text-red-600">{msg}</span>}
    </span>
  );
}

const DRAFT_STATUS_VARIANT: Record<string, "success" | "warning" | "destructive" | "muted"> = {
  pending: "warning", approved: "success", rejected: "destructive", edited: "muted",
};

/** One AI-written, per-company email draft — never sent from here. Approving
 *  only marks it reviewed; actually emailing a prospect still goes through
 *  the existing recipient/send-now path, same safeguards as everything else. */
function DraftCard({ draft }: { draft: PersonalizedEmailDraftItem }) {
  const [pending, start] = useTransition();
  const [editing, setEditing] = useState(false);
  const [subject, setSubject] = useState(draft.subject);
  const [body, setBody] = useState(draft.body);
  const [msg, setMsg] = useState<string | null>(null);
  const router = useRouter();

  function act(status: "approved" | "rejected") {
    start(async () => {
      const r = await reviewPersonalizedEmailDraftAction(draft.id, { status });
      setMsg(r.error);
      if (!r.error) router.refresh();
    });
  }
  function saveEdit() {
    start(async () => {
      const r = await reviewPersonalizedEmailDraftAction(draft.id, { status: "edited", subject, body });
      setMsg(r.error);
      if (!r.error) { setEditing(false); router.refresh(); }
    });
  }

  return (
    <div className="rounded-md border p-3 text-sm">
      <div className="flex items-center justify-between gap-2">
        <div className="font-medium">{draft.companyName}</div>
        <Badge variant={DRAFT_STATUS_VARIANT[draft.reviewStatus] ?? "muted"}>{draft.reviewStatus}</Badge>
      </div>
      <div className="mt-0.5 text-xs text-muted-foreground">
        To: {draft.contactName ?? "no named contact"} {draft.contactEmail ? `<${draft.contactEmail}>` : "(no address on file)"}
      </div>
      <p className="mt-1 text-xs italic text-muted-foreground">Based on: {draft.basis}</p>
      {editing ? (
        <div className="mt-2 space-y-2">
          <Input value={subject} onChange={(e) => setSubject(e.target.value)} className="text-sm" />
          <textarea value={body} onChange={(e) => setBody(e.target.value)} rows={8} className="w-full rounded-md border bg-background p-2 text-sm" />
          <div className="flex gap-2">
            <Button size="sm" disabled={pending} onClick={saveEdit}>Save edit</Button>
            <Button size="sm" variant="ghost" onClick={() => setEditing(false)}>Cancel</Button>
          </div>
        </div>
      ) : (
        <div className="mt-2 space-y-1 rounded bg-muted/40 p-2">
          <div className="font-medium">{draft.subject}</div>
          <div className="whitespace-pre-wrap text-xs text-muted-foreground">{draft.body}</div>
        </div>
      )}
      {draft.reviewStatus === "pending" && !editing && (
        <div className="mt-2 flex gap-1.5">
          <Button size="sm" disabled={pending} onClick={() => act("approved")}>Approve</Button>
          <Button size="sm" variant="outline" disabled={pending} onClick={() => setEditing(true)}>Edit</Button>
          <Button size="sm" variant="destructive" disabled={pending} onClick={() => act("rejected")}>Reject</Button>
        </div>
      )}
      {msg && <span className="mt-1 block text-xs text-red-600">{msg}</span>}
    </div>
  );
}

export function PersonalizedDrafts({ drafts }: { drafts: PersonalizedEmailDraftItem[] }) {
  if (drafts.length === 0) {
    return <p className="text-sm text-muted-foreground">No AI-written drafts for this campaign yet.</p>;
  }
  return <div className="space-y-3">{drafts.map((d) => <DraftCard key={d.id} draft={d} />)}</div>;
}
