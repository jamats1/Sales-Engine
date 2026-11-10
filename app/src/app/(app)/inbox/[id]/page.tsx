import Link from "next/link";
import { notFound } from "next/navigation";
import { requireAppContext } from "@/server/guard";
import { getRepository } from "@/server/db";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Avatar } from "@/components/avatar";
import { formatDate } from "@/lib/utils";
import { ThreadActions, ReplyComposer, NoteComposer, AiBanner } from "../inbox-client";
import { CopyDraftButton } from "./draft-block";
import { Globe, Mail, MapPin, Building2, Briefcase, MessageSquarePlus } from "lucide-react";

export const dynamic = "force-dynamic";

const AI_LABEL: Record<string, string> = {
  positive_interest: "Positive interest", rfq: "Request for quotation", more_info: "Wants more info",
  meeting_request: "Meeting request", pricing_objection: "Pricing objection", not_interested: "Not interested",
  wrong_contact: "Wrong contact", out_of_office: "Out of office", referral: "Referral",
  catalogue_request: "Catalogue request", negotiation: "Negotiation", follow_up_later: "Follow up later",
  automated_response: "Automated response", needs_review: "Needs review",
};

function splitNote(body: string): { isDraft: boolean; title: string; content: string } {
  const isDraft = body.startsWith("DRAFT");
  const lines = body.split("\n");
  return {
    isDraft,
    title: lines[0] ?? "",
    content: lines.slice(1).join("\n").trim(),
  };
}

export default async function ThreadPage({ params }: { params: Promise<{ id: string }> }) {
  const ctx = await requireAppContext();
  const { id } = await params;
  const repo = getRepository();
  const thread = await repo.getThread(id);
  if (!thread || thread.brandId !== ctx.brand.id) notFound();

  const [messages, notes, campaign] = await Promise.all([
    repo.listMessages(id),
    repo.listThreadNotes(id),
    thread.campaignId ? repo.getCampaign(thread.campaignId) : Promise.resolve(null),
  ]);
  const contact = thread.contactId ? await repo.getContactBrief(thread.contactId) : null;
  const classified = [...messages].reverse().find((m) => m.aiClassification);
  const draftNotes = notes.filter((n) => splitNote(n.body).isDraft);
  const internalNotes = notes.filter((n) => !splitNote(n.body).isDraft);
  const displayName = contact?.fullName ?? messages.find((m) => m.direction === "inbound")?.fromAddress ?? "Unknown sender";

  return (
    <div className="space-y-4">
      {/* Conversation header */}
      <Card className="card-hover">
        <CardContent className="flex flex-wrap items-center gap-4 px-5 py-4">
          <Avatar name={contact?.fullName ?? null} email={contact?.email ?? messages.find((m) => m.direction === "inbound")?.fromAddress ?? null} size="lg" />
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-2">
              <h1 className="text-[15px] font-semibold tracking-tight">{displayName}</h1>
              {contact?.title && <span className="text-xs text-muted-foreground">{contact.title}</span>}
              {thread.needsAttention && <Badge variant="warning">needs attention</Badge>}
              {thread.starred && <Badge variant="warning">★ starred</Badge>}
              {campaign && <Badge variant="secondary">{campaign.name}</Badge>}
              {classified && <Badge variant="outline">{AI_LABEL[classified.aiClassification!] ?? classified.aiClassification}</Badge>}
            </div>
            <p className="mt-0.5 truncate text-xs text-muted-foreground">
              {thread.subject || "(no subject)"}
              {contact?.companyName && <span> · {contact.companyName}</span>}
            </p>
          </div>
          <ThreadActions threadId={id} status={thread.status} starred={thread.starred} />
        </CardContent>
      </Card>

      {classified && (
        <AiBanner classification={classified.aiClassification} confidence={classified.aiConfidence}
          summary={classified.aiSummary} action={classified.aiRecommendedAction} />
      )}

      <div className="grid gap-4 xl:grid-cols-[1fr_340px]">
        {/* Main column: messages + composer */}
        <div className="space-y-4">
          <Card>
            <CardHeader className="border-b px-5 py-3">
              <CardTitle className="text-sm font-semibold">Conversation</CardTitle>
              <CardDescription>{messages.length} message(s) · {contact?.email ?? "unlinked sender"}</CardDescription>
            </CardHeader>
            <CardContent className="space-y-4 p-5">
              {messages.map((m) => (
                <div key={m.id} className={`flex gap-3 ${m.direction === "outbound" ? "flex-row-reverse" : ""}`}>
                  <Avatar name={m.direction === "outbound" ? "You" : displayName} email={m.direction === "outbound" ? m.fromAddress : displayName} size="sm" />
                  <div className={`flex max-w-[78%] flex-col ${m.direction === "outbound" ? "items-end" : "items-start"}`}>
                    <div className={`bubble ${m.direction === "outbound" ? "bubble-outbound" : "bubble-inbound"}`}>
                      <p className="whitespace-pre-wrap">{m.bodyText}</p>
                    </div>
                    <div className="mt-1 flex items-center gap-2 text-[11px] text-muted-foreground">
                      <span>{m.direction === "outbound" ? `You · ${m.fromAddress}` : m.fromAddress}</span>
                      <span>·</span>
                      <span>{formatDate(m.createdAt)}</span>
                      {m.aiClassification && m.aiConfidence != null && (
                        <span>{AI_LABEL[m.aiClassification] ?? m.aiClassification} · {Math.round(m.aiConfidence * 100)}%</span>
                      )}
                    </div>
                  </div>
                </div>
              ))}
            </CardContent>
          </Card>

          {thread.status === "open" && (
            <Card className="border-primary/20">
              <CardHeader className="border-b px-5 py-3">
                <CardTitle className="flex items-center gap-2 text-sm font-semibold">
                  <MessageSquarePlus className="h-4 w-4 text-primary" /> Reply as {ctx.user.name ?? ctx.user.email}
                </CardTitle>
                <CardDescription>Sent through the mailbox this conversation arrived on</CardDescription>
              </CardHeader>
              <CardContent className="p-5">
                <ReplyComposer threadId={id} />
              </CardContent>
            </Card>
          )}
        </div>

        {/* Right rail */}
        <div className="space-y-4">
          <Card>
            <CardHeader className="border-b px-5 py-3">
              <CardTitle className="text-sm font-semibold">Contact</CardTitle>
            </CardHeader>
            <CardContent className="space-y-3 p-5 text-sm">
              <div className="flex items-center gap-3">
                <Avatar name={contact?.fullName ?? null} email={contact?.email ?? null} size="lg" />
                <div className="min-w-0">
                  <div className="truncate font-semibold">{contact?.fullName ?? displayName}</div>
                  <div className="truncate text-xs text-muted-foreground">{contact?.title ?? "—"}</div>
                </div>
              </div>
              <div className="space-y-2 text-[13px]">
                <div className="flex items-center gap-2 text-muted-foreground">
                  <Mail className="h-3.5 w-3.5 shrink-0" />
                  <span className="truncate">{contact?.email ?? "not linked to a contact record"}</span>
                </div>
                <div className="flex items-center gap-2 text-muted-foreground">
                  <Building2 className="h-3.5 w-3.5 shrink-0" />
                  <span className="truncate">{contact?.companyName ?? "—"}</span>
                </div>
                {contact?.country && (
                  <div className="flex items-center gap-2 text-muted-foreground">
                    <MapPin className="h-3.5 w-3.5 shrink-0" />
                    <span>{contact.country}</span>
                  </div>
                )}
                {contact?.industry && (
                  <div className="flex items-center gap-2 text-muted-foreground">
                    <Briefcase className="h-3.5 w-3.5 shrink-0" />
                    <span>{contact.industry}</span>
                  </div>
                )}
                {contact?.website && (
                  <div className="flex items-center gap-2">
                    <Globe className="h-3.5 w-3.5 shrink-0 text-muted-foreground" />
                    <a href={contact.website} target="_blank" rel="noreferrer" className="truncate text-primary hover:underline">{contact.website.replace(/^https?:\/\//, "")}</a>
                  </div>
                )}
              </div>
            </CardContent>
          </Card>

          <Card>
            <CardHeader className="border-b px-5 py-3">
              <CardTitle className="text-sm font-semibold">Drafts & notes</CardTitle>
              <CardDescription>Drafts are suggestions — never sent automatically</CardDescription>
            </CardHeader>
            <CardContent className="space-y-3 p-5">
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
              <NoteComposer threadId={id} />
            </CardContent>
          </Card>
        </div>
      </div>
    </div>
  );
}
