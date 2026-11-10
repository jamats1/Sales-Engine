import Link from "next/link";
import { notFound } from "next/navigation";
import { requireAppContext } from "@/server/guard";
import { getRepository } from "@/server/db";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { formatDate } from "@/lib/utils";
import { ThreadActions, ReplyComposer, NoteComposer, AiBanner } from "../inbox-client";

export const dynamic = "force-dynamic";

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

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <Link href="/inbox" className="text-sm text-muted-foreground hover:underline">← Inbox</Link>
          <h1 className="mt-1 text-xl font-semibold tracking-tight">{thread.subject || "(no subject)"}</h1>
          <p className="text-sm text-muted-foreground">
            {contact?.fullName ?? "Unknown sender"} {contact?.email ? `· ${contact.email}` : ""}
            {campaign ? <> · campaign: <span className="font-medium">{campaign.name}</span></> : null}
          </p>
        </div>
        <ThreadActions threadId={id} status={thread.status} starred={thread.starred} />
      </div>

      {classified && (
        <AiBanner classification={classified.aiClassification} confidence={classified.aiConfidence}
          summary={classified.aiSummary} action={classified.aiRecommendedAction} />
      )}

      <div className="grid gap-4 xl:grid-cols-3">
        <div className="space-y-4 xl:col-span-2">
          <Card>
            <CardHeader className="border-b px-5 py-3">
              <CardTitle className="text-sm font-semibold">Conversation</CardTitle>
              <CardDescription>{messages.length} message(s)</CardDescription>
            </CardHeader>
            <CardContent className="space-y-4 p-5">
              {messages.map((m) => (
                <div key={m.id} className={`rounded-md border p-3 ${m.direction === "outbound" ? "ml-8 bg-muted/40" : "mr-8"}`}>
                  <div className="mb-1 flex items-center justify-between text-xs text-muted-foreground">
                    <span>{m.direction === "outbound" ? `From ${m.fromAddress}` : `From ${m.fromAddress}`}</span>
                    <span>{formatDate(m.createdAt)}</span>
                  </div>
                  <div className="text-sm font-medium">{m.subject}</div>
                  <p className="mt-1 whitespace-pre-wrap text-sm">{m.bodyText}</p>
                  {m.aiClassification && (
                    <div className="mt-2"><Badge variant="muted">{m.aiClassification.replace(/_/g, " ")}</Badge></div>
                  )}
                </div>
              ))}
              {thread.status === "open" && <ReplyComposer threadId={id} />}
            </CardContent>
          </Card>
        </div>

        <div className="space-y-4">
          <Card>
            <CardHeader className="border-b px-5 py-3">
              <CardTitle className="text-sm font-semibold">Contact & company</CardTitle>
            </CardHeader>
            <CardContent className="space-y-2 p-5 text-sm">
              {contact ? (
                <>
                  <div><span className="text-muted-foreground">Name:</span> {contact.fullName ?? "—"}</div>
                  <div><span className="text-muted-foreground">Title:</span> {contact.title ?? "—"}</div>
                  <div><span className="text-muted-foreground">Email:</span> {contact.email ?? "—"}</div>
                  <div><span className="text-muted-foreground">Company:</span> {contact.companyName ?? "—"}</div>
                  <div><span className="text-muted-foreground">Industry:</span> {contact.industry ?? "—"}</div>
                  <div><span className="text-muted-foreground">Country:</span> {contact.country ?? "—"}</div>
                  {contact.website && (
                    <a href={contact.website} target="_blank" rel="noreferrer" className="block text-primary hover:underline">{contact.website}</a>
                  )}
                  {thread.contactId && (
                    <Link href={`/companies`} className="block text-primary hover:underline">Open company record →</Link>
                  )}
                </>
              ) : (
                <p className="text-muted-foreground">Sender is not linked to a contact yet — replies to campaign emails link automatically.</p>
              )}
            </CardContent>
          </Card>

          <Card>
            <CardHeader className="border-b px-5 py-3">
              <CardTitle className="text-sm font-semibold">Internal notes ({notes.length})</CardTitle>
              <CardDescription>Visible to your team only — never sent to the contact</CardDescription>
            </CardHeader>
            <CardContent className="space-y-3 p-5">
              {notes.map((n) => (
                <div key={n.id} className="rounded-md border bg-muted/30 p-2.5 text-sm">
                  <div className="mb-1 text-xs text-muted-foreground">{formatDate(n.createdAt)}</div>
                  <p className="whitespace-pre-wrap">{n.body}</p>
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
