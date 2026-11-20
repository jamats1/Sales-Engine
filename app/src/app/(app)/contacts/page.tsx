import Link from "next/link";
import { requireAppContext } from "@/server/guard";
import { getRepository } from "@/server/db";
import { setContactReviewAction, verifyContactEmailAction } from "@/server/actions";
import { Badge } from "@/components/ui/badge";
import { Avatar } from "@/components/avatar";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { formatDate } from "@/lib/utils";
import { ContactForm } from "./contact-form";
import { ContactImportForm } from "./import-form";
import { Users, Mail, CheckCircle2, XCircle, Clock, AlertCircle } from "lucide-react";

export const dynamic = "force-dynamic";

function emailBadgeVariant(s: string): "success" | "destructive" | "secondary" | "warning" | "outline" {
  if (s === "verified") return "success";
  if (s === "invalid") return "destructive";
  if (s === "accept_all") return "warning";
  if (s === "generated") return "outline";
  return "secondary";
}

export default async function ContactsPage({ searchParams }: { searchParams: Promise<{ review?: string }> }) {
  const ctx = await requireAppContext();
  const { review } = await searchParams;
  const filter = ["pending", "approved", "rejected"].includes(review ?? "")
    ? (review as "pending" | "approved" | "rejected")
    : undefined;
  const repo = getRepository();
  const canEdit = ctx.brand.role !== "sales";

  const [{ items, total }, pendingQueue, companies, providerSettings, budget] = await Promise.all([
    repo.listContacts(ctx.brand.id, { reviewStatus: filter, limit: 200 }),
    repo.listContacts(ctx.brand.id, { reviewStatus: "pending", limit: 1 }),
    repo.listBrandCompanies(ctx.brand.id, { limit: 1000, sort: "name", dir: "asc" }),
    repo.listProviderSettings(),
    repo.getBudgetSettings(),
  ]);
  // The free check needs no key/budget and is enabled by default; Hunter
  // is an optional, still-paid upgrade that additionally needs a key and
  // isn't blocked by free-only mode's own rule (which only restricts PAID
  // providers) - either one being enabled is enough to show "Verify".
  const canVerify = !!providerSettings.find((s) => s.provider === "free_verify")?.enabled
    || (!budget.freeOnly && !!providerSettings.find((s) => s.provider === "hunter_verify")?.enabled);

  async function reviewAction(contactId: string, status: string) {
    "use server";
    const fd = new FormData();
    fd.append("contactIds", contactId);
    fd.set("status", status);
    await setContactReviewAction(fd);
  }

  async function verifyAction(contactId: string) {
    "use server";
    const fd = new FormData();
    fd.set("contactId", contactId);
    await verifyContactEmailAction(fd);
  }

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-violet-500/15 shadow-sm">
            <Users className="h-5 w-5 text-violet-400" />
          </span>
          <div>
            <h1 className="text-xl font-semibold tracking-tight">Contacts</h1>
            <p className="text-sm text-muted-foreground">
              <span className="font-medium tabular-nums">{total}</span> contact{total === 1 ? "" : "s"} in <span className="font-medium">{ctx.brand.name}</span>
            </p>
          </div>
        </div>
      </div>

      {/* Stats + filters */}
      <div className="flex flex-wrap items-center gap-2 text-sm">
        {[undefined, "pending", "approved", "rejected"].map((s) => {
          const icon = s === "pending" ? <Clock className="h-3 w-3" /> : s === "approved" ? <CheckCircle2 className="h-3 w-3" /> : s === "rejected" ? <XCircle className="h-3 w-3" /> : <AlertCircle className="h-3 w-3" />;
          return (
            <Link key={s ?? "all"} href={s ? `/contacts?review=${s}` : "/contacts"}>
              <Badge variant={(filter ?? undefined) === s ? "default" : "outline"} className="gap-1.5">
                {icon} {s ?? "all"}
              </Badge>
            </Link>
          );
        })}
        {pendingQueue.total > 0 && (
          <span className="ml-2 text-xs font-medium text-amber-600 dark:text-amber-400">
            {pendingQueue.total} contact(s) waiting for review
          </span>
        )}
      </div>

      {canEdit && (
        <Card>
          <CardHeader>
            <CardTitle>Add contact</CardTitle>
            <CardDescription>Source URL is required — every contact must be traceable to where it was found.</CardDescription>
          </CardHeader>
          <CardContent>
            <ContactForm companies={companies.items.map((c) => ({ id: c.id, name: c.displayName }))} />
          </CardContent>
        </Card>
      )}

      {canEdit && (
        <Card>
          <CardHeader>
            <CardTitle>Import contacts from a spreadsheet</CardTitle>
            <CardDescription>Bring in an existing list — one row per contact, company included.</CardDescription>
          </CardHeader>
          <CardContent>
            <ContactImportForm />
          </CardContent>
        </Card>
      )}

      <Card>
        <CardHeader className="border-b px-5 py-3">
          <CardTitle className="text-sm font-semibold">Contacts ({total})</CardTitle>
          <CardDescription>Decision-makers and procurement stakeholders</CardDescription>
        </CardHeader>
        <CardContent className="p-0">
          {items.length === 0 ? (
            <div className="flex flex-col items-center justify-center py-10 text-center">
              <Mail className="mb-2 h-8 w-8 text-muted-foreground/30" />
              <p className="text-sm font-medium text-muted-foreground">No contacts recorded{filter ? ` with status "${filter}"` : ""}.</p>
            </div>
          ) : (
            <div className="overflow-x-auto p-2">
              <table className="data-table">
                <thead>
                  <tr>
                    <th className="pl-3">Name</th>
                    <th>Role</th>
                    <th>Company</th>
                    <th>Email</th>
                    <th>Email status</th>
                    <th>Confidence</th>
                    <th>Review</th>
                    <th>Added</th>
                    {canEdit && <th className="pr-3 text-right">Actions</th>}
                  </tr>
                </thead>
                <tbody>
                  {items.map((c) => (
                    <tr key={c.id}>
                      <td className="pl-3">
                        <div className="flex items-center gap-2.5">
                          <Avatar name={c.fullName} email={c.email} size="sm" />
                          <div className="min-w-0">
                            <div className="font-medium text-[13px] truncate">{c.fullName}</div>
                            {c.profileUrl && (
                              <a href={c.profileUrl} target="_blank" rel="noreferrer" className="text-[11px] text-primary hover:underline">profile ↗</a>
                            )}
                          </div>
                        </div>
                      </td>
                      <td className="max-w-40">
                        <div className="truncate text-[13px]">{c.role ?? "—"}</div>
                        {c.department && <div className="truncate text-[11px] text-muted-foreground">{c.department}</div>}
                      </td>
                      <td>
                        <Link href={`/companies/${c.companyId}`} className="text-[13px] text-primary hover:underline">
                          {c.companyName ?? "—"}
                        </Link>
                      </td>
                      <td className="max-w-48 truncate text-xs">{c.email ?? "—"}</td>
                      <td>
                        <Badge variant={emailBadgeVariant(c.emailStatus)} className="text-[11px]">{c.emailStatus}</Badge>
                        {c.discoveredBy && (
                          <div className="mt-0.5 text-[10px] text-muted-foreground">via {c.discoveredBy}</div>
                        )}
                      </td>
                      <td className="text-xs tabular-nums">{c.confidence ?? "—"}</td>
                      <td>
                        <Badge variant={c.reviewStatus === "approved" ? "success" : c.reviewStatus === "rejected" ? "destructive" : "warning"} className="text-[11px]">
                          {c.reviewStatus}
                        </Badge>
                      </td>
                      <td className="whitespace-nowrap text-xs tabular-nums">{formatDate(c.createdAt)}</td>
                      {canEdit && (
                        <td className="whitespace-nowrap pr-3 text-right">
                          <div className="flex items-center justify-end gap-1">
                            {c.reviewStatus === "pending" && (
                              <>
                                <form action={reviewAction.bind(null, c.id, "approved")}>
                                  <Button size="sm" variant="outline" className="h-7 text-[11px] px-2">
                                    <CheckCircle2 className="mr-1 h-3 w-3 text-emerald-500" /> Approve
                                  </Button>
                                </form>
                                <form action={reviewAction.bind(null, c.id, "rejected")}>
                                  <Button size="sm" variant="ghost" className="h-7 text-[11px] px-2">
                                    <XCircle className="mr-1 h-3 w-3" /> Reject
                                  </Button>
                                </form>
                              </>
                            )}
                            {canVerify && c.email && (c.emailStatus === "found" || c.emailStatus === "generated") && (
                              <form action={verifyAction.bind(null, c.id)}>
                                <Button size="sm" variant="ghost" className="h-7 text-[11px] px-2">
                                  <Mail className="mr-1 h-3 w-3" /> Verify
                                </Button>
                              </form>
                            )}
                          </div>
                        </td>
                      )}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
