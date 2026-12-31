import Link from "next/link";
import { notFound } from "next/navigation";
import { getRepository } from "@/server/db";
import { Avatar } from "@/components/avatar";
import { formatDate } from "@/lib/utils";
import { ThreadActions, ReplyComposer, NoteComposer, AiBanner, MarkThreadRead, ForwardComposer } from "./inbox-client";
import { LeadDataToggle } from "./lead-data-toggle";
import { CopyDraftButton } from "./draft-block";
import { TempPill, leadTemp } from "./conversation-list";
import { Building2, ArrowLeft, Paperclip, Briefcase } from "lucide-react";
import { segmentBodyLinks } from "@/server/email/body-links";
import { isOutboundSendingEnabled } from "@/server/email/outbound-mode";

function BodyText({ text }: { text: string }) {
  return (
    <>
      {segmentBodyLinks(text).map((seg, i) =>
        seg.type === "link" ? (
          <a key={i} href={seg.href} target="_blank" rel="noopener noreferrer"
            className="text-primary underline hover:no-underline">
            {seg.label}
          </a>
        ) : (
          <span key={i}>{seg.value}</span>
        ),
      )}
    </>
  );
}

function formatBytes(n: number): string {
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(0)} KB`;
  return `${(n / (1024 * 1024)).toFixed(1)} MB`;
}

export const AI_LABEL: Record<string, string> = {
  positive_interest: "Positive interest", rfq: "Request for quotation", more_info: "Wants more info",
  meeting_request: "Meeting request", pricing_objection: "Pricing objection", not_interested: "Not interested",
  wrong_contact: "Wrong contact", out_of_office: "Out of office", referral: "Referral",
  catalogue_request: "Catalogue request", negotiation: "Negotiation", follow_up_later: "Follow up later",
  automated_response: "Automated response", needs_review: "Needs review",
};

function splitNote(body: string): { isDraft: boolean; title: string; content: string } {
  const isDraft = body.startsWith("DRAFT");
  const lines = body.split("\n");
  return { isDraft, title: lines[0] ?? "", content: lines.slice(1).join("\n").trim() };
}

export async function ConversationDetail({ threadId, brandId, basePath }: { threadId: string; brandId: string; basePath: "/inbox" | "/sent" }) {
  const repo = getRepository();
  const thread = await repo.getThread(threadId);
  if (!thread || thread.brandId !== brandId) notFound();

  const [messages, notes, campaign, opportunity] = await Promise.all([
    repo.listMessages(threadId),
    repo.listThreadNotes(threadId),
    thread.campaignId ? repo.getCampaign(thread.campaignId) : Promise.resolve(null),
    thread.companyId
      ? repo.listOpportunities(brandId, { origin: "email_reply", buyerCompanyId: thread.companyId, limit: 1 })
          .then((r) => r.items[0] ?? null)
      : Promise.resolve(null),
  ]);
  const contact = thread.contactId ? await repo.getContactBrief(thread.contactId) : null;
  const attachmentsByMessage = new Map(
    await Promise.all(messages.map(async (m) => [m.id, await repo.listAttachments(m.id)] as const)),
  );
  const classified = [...messages].reverse().find((m) => m.aiClassification);
  const draftNotes = notes.filter((n) => splitNote(n.body).isDraft);
  const internalNotes = notes.filter((n) => !splitNote(n.body).isDraft);
  const displayName = contact?.fullName ?? messages.find((m) => m.direction === "inbound")?.fromAddress ?? "Unknown sender";
  const lastInbound = [...messages].reverse().find((m) => m.direction === "inbound");
  const hasOtherRecipients = !!lastInbound && lastInbound.toAddresses.length + lastInbound.ccAddresses.length > 1;
  const outboundSendingEnabled = isOutboundSendingEnabled();

  return (
    <div className="flex h-full min-w-0 flex-col">
      <MarkThreadRead threadId={threadId} isRead={thread.isRead} />
      {/*
        Header. `flex-wrap` + a real min-width floor on the name/details
        block (instead of min-w-0) matters specifically on narrow screens:
        with the back-button, avatar, and the Lead data/Star/Archive cluster
        all shrink-0, a mobile-width (390px) measurement here showed this
        block's computed width forced all the way down to 0 - there simply
        isn't room for a readable name AND three full-size buttons on one
        line. Giving it a floor means the action cluster (last in DOM order)
        is what wraps to its own row below instead, once a screen is too
        narrow for both - the name stays readable at every width, and nothing
        before it or after it collides. On a wide screen it's never close to
        the floor and everything stays on one line exactly as before.
      */}
      <div className="flex min-w-0 flex-wrap items-center gap-3 border-b px-5 py-3">
        <Link href={basePath} className="shrink-0 rounded-md p-1.5 text-muted-foreground hover:bg-accent hover:text-foreground md:hidden" aria-label="Back to conversation list">
          <ArrowLeft className="h-4 w-4" />
        </Link>
        <Avatar name={contact?.fullName ?? null} email={contact?.email ?? messages.find((m) => m.direction === "inbound")?.fromAddress ?? null} size="md" />
        <div className="min-w-[140px] flex-1">
          <div className="min-w-0 truncate">
            <span className="text-[14.5px] font-semibold">{displayName}</span>
          </div>
          {/*
            `shrink-0` here used to mean "never shrink" - fine while there's
            room, but once the trailing action cluster and a long contact
            name left almost nothing for this row (confirmed in dev tools:
            this block measured 61px wide at 1024px with a long name/title),
            a shrink-0 span can't get any smaller and just overflows its own
            box instead, painting over whatever sits to its right. `min-w-0`
            (overriding the default content-based auto-minimum) lets these
            actually shrink to fit, and `truncate` turns that into a clean
            ellipsis instead of visible overflow.
          */}
          {(contact?.title || contact?.companyName) && (
            <div className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-0.5">
              {contact?.title && <span className="min-w-0 max-w-full truncate text-xs text-muted-foreground">{contact.title}</span>}
              {contact?.companyName && (
                <span className="inline-flex min-w-0 max-w-full shrink items-center gap-1 rounded-full border bg-secondary/40 px-2 py-0.5 text-[11px] text-muted-foreground">
                  <Building2 className="h-3 w-3 shrink-0" /><span className="min-w-0 truncate">{contact.companyName}</span>
                </span>
              )}
            </div>
          )}
          <p className="truncate text-xs text-muted-foreground">{thread.subject || "(no subject)"} · {messages.length} message{messages.length === 1 ? "" : "s"}</p>
        </div>
        {/* Grouped and shrink-0 so Lead data / lead-temp / Star / Archive
         * never get squeezed or wrap awkwardly - the name/company block
         * above (min-w-0 flex-1, truncating) absorbs all the shrinking
         * instead, so this cluster stays aligned and collision-free at any
         * width. */}
        <div className="flex shrink-0 items-center gap-2">
          {opportunity && (
            <Link
              href={`/pipeline?origin=email_reply`}
              className="flex items-center gap-1.5 rounded-md border px-2.5 py-1.5 text-[12px] font-medium text-muted-foreground hover:bg-accent hover:text-foreground"
              title={`This reply created or advanced a pipeline opportunity (stage: ${opportunity.stage.replaceAll("_", " ")})`}
            >
              <Briefcase className="h-3.5 w-3.5" /> Pipeline: {opportunity.stage.replaceAll("_", " ")}
            </Link>
          )}
          <LeadDataToggle contact={contact} campaignName={campaign?.name ?? null} />
          <TempPill temp={leadTemp(classified?.aiClassification ?? null)} />
          <ThreadActions threadId={threadId} status={thread.status} starred={thread.starred} />
        </div>
      </div>

      {classified && (
        <div className="border-b px-5 py-2">
          <AiBanner classification={classified.aiClassification} confidence={classified.aiConfidence}
            summary={classified.aiSummary} action={classified.aiRecommendedAction} />
        </div>
      )}

      {/* Flat message thread — sender + timestamp line, no chat bubbles, matches the reference */}
      <div className="flex-1 overflow-y-auto scrollbar-thin">
        <div className="mx-auto max-w-[760px] px-6 py-4">
          {messages.map((m, i) => {
            const senderName = m.direction === "inbound" ? (contact?.fullName ?? m.fromAddress) : "You";
            return (
              <div key={m.id} className={i > 0 ? "border-t pt-4 mt-4" : ""}>
                <div className="mb-1.5 flex items-center gap-2">
                  <Avatar name={senderName} email={m.fromAddress} size="sm" />
                  <span className="text-[13px] font-semibold">{senderName}</span>
                  <span className="truncate text-[12px] text-muted-foreground">{m.fromAddress}</span>
                  <span className="ml-auto shrink-0 text-[11px] text-muted-foreground">{formatDate(m.createdAt)}</span>
                </div>
                {m.ccAddresses.length > 0 && (
                  <p className="pl-[30px] text-[11px] text-muted-foreground">Cc: {m.ccAddresses.join(", ")}</p>
                )}
                <p className="whitespace-pre-wrap pl-[30px] text-[13.5px] leading-relaxed text-foreground">
                  <BodyText text={m.bodyText} />
                </p>
                {m.aiClassification && (
                  <p className="pl-[30px] pt-1 text-[11px] text-muted-foreground">{AI_LABEL[m.aiClassification] ?? m.aiClassification}</p>
                )}
                {(attachmentsByMessage.get(m.id) ?? []).length > 0 && (
                  <div className="ml-[30px] mt-2 flex flex-wrap gap-1.5">
                    {attachmentsByMessage.get(m.id)!.map((a) => (
                      <a key={a.id} href={`/api/email/attachments/${a.id}`}
                        className="flex items-center gap-1.5 rounded-md border bg-muted/40 px-2 py-1 text-[11.5px] hover:bg-muted/70">
                        <Paperclip className="h-3 w-3 text-muted-foreground" />
                        <span className="max-w-[200px] truncate">{a.filename}</span>
                        <span className="text-muted-foreground/70">{formatBytes(a.sizeBytes)}</span>
                      </a>
                    ))}
                  </div>
                )}
                {outboundSendingEnabled && <ForwardComposer messageId={m.id} />}
              </div>
            );
          })}

          {(draftNotes.length > 0 || internalNotes.length > 0) && (
            <div className="mt-5 space-y-3 border-t pt-4">
              {draftNotes.map((n) => {
                const d = splitNote(n.body);
                return (
                  <div key={n.id} className="draft-callout">
                    <div className="mb-1 flex items-center gap-2">
                      <span className="text-[11px] font-semibold" style={{ color: "hsl(var(--purple))" }}>DRAFT — not sent</span>
                      <CopyDraftButton text={d.content} />
                    </div>
                    <p className="whitespace-pre-wrap text-sm leading-relaxed">{d.content}</p>
                  </div>
                );
              })}
              {internalNotes.map((n) => (
                <div key={n.id} className="rounded-lg border-l-4 border-amber-400/60 bg-secondary/50 p-3 text-sm">
                  <div className="mb-1 text-[11px] font-semibold text-amber-400">Internal note · {formatDate(n.createdAt)}</div>
                  <p className="whitespace-pre-wrap leading-relaxed">{n.body}</p>
                </div>
              ))}
            </div>
          )}
          <div className="pt-3">
            <NoteComposer threadId={threadId} />
          </div>
        </div>
      </div>

      {/* Composer — sticky at the bottom of the conversation panel */}
      {thread.status === "open" && (
        <div className="border-t bg-background p-3">
          <div className="mx-auto max-w-[760px]">
            {outboundSendingEnabled ? (
              <ReplyComposer threadId={threadId} hasOtherRecipients={hasOtherRecipients} />
            ) : (
              <p className="rounded-lg border border-amber-500/30 bg-amber-500/10 px-3 py-2 text-xs text-amber-700 dark:text-amber-300">
                Outbound email is paused in this Vercel-only recovery deployment. Replying and forwarding are disabled;
                inbox history and internal notes remain available.
              </p>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
