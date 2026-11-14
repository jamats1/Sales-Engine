"use client";

import { useActionState, useEffect, useRef, useState, useTransition } from "react";
import Link from "next/link";
import {
  replyToThreadAction, updateThreadAction, addThreadNoteAction, forwardMessageAction,
} from "@/server/email-actions";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";

export function InboxFilter({ current }: { current: string }) {
  return (
    <div className="inline-flex rounded-md border bg-muted/50 p-0.5">
      {[{ v: "open", l: "Open" }, { v: "archived", l: "Archived" }].map((o) => (
        <Link key={o.v} href={`/inbox?status=${o.v}`}
          className={`rounded-[5px] px-3 py-1 text-xs font-medium ${current === o.v ? "bg-card shadow-sm" : "text-muted-foreground"}`}>
          {o.l}
        </Link>
      ))}
    </div>
  );
}

const AI_LABEL: Record<string, string> = {
  positive_interest: "Positive interest", rfq: "Request for quotation", more_info: "Wants more info",
  meeting_request: "Meeting request", pricing_objection: "Pricing objection", not_interested: "Not interested",
  wrong_contact: "Wrong contact", out_of_office: "Out of office", referral: "Referral",
  catalogue_request: "Catalogue request", negotiation: "Negotiation", follow_up_later: "Follow up later",
  automated_response: "Automated response", needs_review: "Needs review",
};

export function ThreadActions({ threadId, status, starred }: { threadId: string; status: string; starred: boolean }) {
  const [pending, start] = useTransition();
  return (
    <div className="flex items-center gap-1.5">
      <Button variant="outline" size="sm" disabled={pending}
        onClick={() => start(async () => { await updateThreadAction(threadId, { starred: !starred }); })}>
        {starred ? "Unstar" : "Star"}
      </Button>
      <Button variant="outline" size="sm" disabled={pending}
        onClick={() => start(async () => { await updateThreadAction(threadId, { status: status === "archived" ? "open" : "archived" }); })}>
        {status === "archived" ? "Unarchive" : "Archive"}
      </Button>
    </div>
  );
}

/** Marks a thread read once, the moment its detail view actually mounts -
 *  not during the page's own server render (a write as a side effect of
 *  rendering isn't something this app does anywhere else). Renders nothing;
 *  skips the call entirely if the thread is already read, so opening an
 *  already-read thread repeatedly causes no extra writes. */
export function MarkThreadRead({ threadId, isRead }: { threadId: string; isRead: boolean }) {
  useEffect(() => {
    if (!isRead) void updateThreadAction(threadId, { isRead: true });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [threadId, isRead]);
  return null;
}

/** Collapsed behind a "Forward" link until clicked - most messages never
 *  get forwarded, so this stays out of the way by default. */
export function ForwardComposer({ messageId }: { messageId: string }) {
  const [open, setOpen] = useState(false);
  const [state, formAction, pending] = useActionState(
    async (_p: { error: string | null; sent: number; suppressedCcBcc?: string[] }, fd: FormData) => {
      const r = await forwardMessageAction(messageId, fd);
      return { error: r.error, sent: r.error ? 0 : 1, suppressedCcBcc: r.suppressedCcBcc };
    },
    { error: null as string | null, sent: 0, suppressedCcBcc: undefined as string[] | undefined },
  );
  const formRef = useRef<HTMLFormElement>(null);

  if (!open) {
    return <button type="button" onClick={() => setOpen(true)} className="pl-[30px] pt-1 text-[11px] text-primary hover:underline">Forward</button>;
  }
  return (
    <form ref={formRef} action={formAction} className="ml-[30px] mt-1.5 space-y-1.5 rounded-md border bg-muted/30 p-2.5">
      <Input name="to" type="email" required placeholder="Forward to…" className="h-7 text-[12px]" />
      <div className="grid gap-1.5 sm:grid-cols-2">
        <Input name="cc" placeholder="Cc (comma-separated)" className="h-7 text-[12px]" />
        <Input name="bcc" placeholder="Bcc (comma-separated)" className="h-7 text-[12px]" />
      </div>
      <textarea name="note" rows={2} placeholder="Add a note (optional)"
        className="w-full rounded-md border border-input bg-background px-2 py-1 text-[12px] resize-none" />
      <input type="file" name="attachments" multiple className="block w-full text-[11px] text-muted-foreground file:mr-2 file:rounded-md file:border file:bg-muted/40 file:px-2 file:py-1 file:text-[11px]" />
      <p className="text-[10px] text-muted-foreground/60">The original message&apos;s own attachments are included automatically.</p>
      <div className="flex items-center gap-2">
        <Button type="submit" size="sm" className="h-7 px-2.5 text-[11px]" disabled={pending}>{pending ? "Forwarding…" : "Forward"}</Button>
        <Button type="button" variant="ghost" size="sm" className="h-7 px-2.5 text-[11px]" onClick={() => setOpen(false)}>Cancel</Button>
        {state.sent > 0 && !state.error && <span className="text-[11px] text-emerald-500">Forwarded.</span>}
      </div>
      {state.error && <p className="text-[11px] text-red-500">{state.error}</p>}
      {state.suppressedCcBcc && state.suppressedCcBcc.length > 0 && (
        <p className="text-[11px] text-amber-500">Skipped suppressed: {state.suppressedCcBcc.join(", ")}</p>
      )}
    </form>
  );
}

export function ReplyComposer({ threadId, hasOtherRecipients }: { threadId: string; hasOtherRecipients: boolean }) {
  const [state, formAction, pending] = useActionState(
    async (_p: { error: string | null; sent: number; suppressedCcBcc?: string[] }, fd: FormData) => {
      const r = await replyToThreadAction(threadId, fd);
      return { error: r.error, sent: r.error ? 0 : 1, suppressedCcBcc: r.suppressedCcBcc };
    },
    { error: null as string | null, sent: 0, suppressedCcBcc: undefined as string[] | undefined },
  );
  const [body, setBody] = useState("");
  const [lastSent, setLastSent] = useState(0);
  const [showCcBcc, setShowCcBcc] = useState(false);
  const [replyAll, setReplyAll] = useState(false);
  const formRef = useRef<HTMLFormElement>(null);
  useEffect(() => {
    if (state.sent > lastSent) {
      setBody("");
      setLastSent(state.sent);
    }
  }, [state, lastSent]);
  return (
    <form ref={formRef} action={formAction} className="space-y-2">
      {hasOtherRecipients && (
        <label className="flex items-center gap-1.5 text-[11px] text-muted-foreground">
          <input type="checkbox" name="replyAll" checked={replyAll} onChange={(e) => setReplyAll(e.target.checked)} className="h-3.5 w-3.5 rounded border-input" />
          Reply all (include everyone else on the original message)
        </label>
      )}
      {!showCcBcc ? (
        <button type="button" onClick={() => setShowCcBcc(true)} className="text-[11px] text-primary hover:underline">Add Cc/Bcc</button>
      ) : (
        <div className="grid gap-1.5 sm:grid-cols-2">
          <input name="cc" placeholder="Cc (comma-separated)" disabled={replyAll}
            className="h-7 rounded-md border border-input bg-background px-2 text-[12px] disabled:opacity-50" />
          <input name="bcc" placeholder="Bcc (comma-separated)"
            className="h-7 rounded-md border border-input bg-background px-2 text-[12px]" />
        </div>
      )}
      <textarea name="body" rows={3} required value={body} onChange={(e) => setBody(e.target.value)}
        onKeyDown={(e) => {
          if ((e.metaKey || e.ctrlKey) && e.key === "Enter") {
            e.preventDefault();
            if (!pending && body.trim().length >= 2) formRef.current?.requestSubmit();
          }
        }}
        placeholder="Write your reply… (⌘ + Enter to send)"
        className="w-full rounded-lg border border-input bg-background px-3 py-2 text-[13px] text-foreground resize-none focus:outline-none focus:ring-1 focus:ring-primary/50" />
      <input type="file" name="attachments" multiple className="block w-full text-[11px] text-muted-foreground file:mr-2 file:rounded-md file:border file:bg-muted/40 file:px-2 file:py-1 file:text-[11px]" />
      <div className="flex items-center justify-between">
        <span className="text-[10px] text-muted-foreground/50">Sent through the connected mailbox · attachments up to 20MB each, 25MB total</span>
        <Button type="submit" size="sm" className="h-7 px-3 text-[11px] gap-1.5" disabled={pending}>
          {pending ? "Sending…" : "Send reply"}
        </Button>
      </div>
      {state.error && <p className="text-xs text-red-500">{state.error}</p>}
      {state.sent > 0 && !state.error && <p className="text-xs text-emerald-500">Reply sent.</p>}
      {state.suppressedCcBcc && state.suppressedCcBcc.length > 0 && (
        <p className="text-xs text-amber-500">
          Sent, but skipped {state.suppressedCcBcc.length === 1 ? "this address" : "these addresses"} (suppressed — unsubscribed/bounced/blocked): {state.suppressedCcBcc.join(", ")}
        </p>
      )}
    </form>
  );
}

export function NoteComposer({ threadId }: { threadId: string }) {
  const [state, formAction, pending] = useActionState(
    async (_p: { error: string | null }, fd: FormData) => addThreadNoteAction(threadId, fd),
    { error: null as string | null },
  );
  return (
    <form action={formAction} className="space-y-2">
      <textarea name="body" rows={2} required placeholder="Internal note (visible to your team only)…"
        className="w-full rounded-md border border-input bg-background px-2 py-1 text-sm" />
      <div className="flex items-center gap-3">
        <Button type="submit" variant="outline" size="sm" disabled={pending}>{pending ? "Saving…" : "Add note"}</Button>
        {state.error && <p className="text-sm text-red-600">{state.error}</p>}
      </div>
    </form>
  );
}

export function AiBanner({ classification, confidence, summary, action }: {
  classification: string | null; confidence: number | null; summary: string | null; action: string | null;
}) {
  if (!classification) return null;
  const tone = classification === "positive_interest" || classification === "meeting_request" || classification === "rfq"
    ? "border-emerald-500/30 bg-emerald-500/5"
    : classification === "not_interested" || classification === "wrong_contact"
      ? "border-border bg-muted/40"
      : "border-amber-500/30 bg-amber-500/5";
  return (
    <div className={`rounded-md border p-2.5 text-xs ${tone}`}>
      <div className="font-medium">{AI_LABEL[classification] ?? classification}
        {confidence != null && <span className="ml-2 font-normal text-muted-foreground">{Math.round(confidence * 100)}% confident</span>}
      </div>
      {summary && <div className="mt-0.5 text-muted-foreground">{summary}</div>}
      {action && <div className="mt-0.5">Suggested: {action}</div>}
    </div>
  );
}
