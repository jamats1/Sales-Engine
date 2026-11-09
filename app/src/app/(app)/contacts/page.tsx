import Link from "next/link";
import { requireAppContext } from "@/server/guard";
import { getRepository } from "@/server/db";
import { setContactReviewAction, verifyContactEmailAction } from "@/server/actions";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { formatDate } from "@/lib/utils";
import { ContactForm } from "./contact-form";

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
  const canVerify = !budget.freeOnly && !!providerSettings.find((s) => s.provider === "hunter_verify")?.enabled;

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
      <div>
        <h1 className="text-xl font-semibold">Contacts — {ctx.brand.name}</h1>
        <p className="text-sm text-muted-foreground">
          Decision-makers and procurement stakeholders. Discovered contacts stay pending until a human
          approves them; emails are only marked verified after a genuine verifier response.
        </p>
      </div>

      <div className="flex items-center gap-2 text-sm">
        {[undefined, "pending", "approved", "rejected"].map((s) => (
          <Link key={s ?? "all"} href={s ? `/contacts?review=${s}` : "/contacts"}>
            <Badge variant={(filter ?? undefined) === s ? "default" : "outline"}>{s ?? "all"}</Badge>
          </Link>
        ))}
        {pendingQueue.total > 0 && (
          <span className="text-xs text-amber-700">{pendingQueue.total} contact(s) waiting for review</span>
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

      <Card>
        <CardHeader>
          <CardTitle>Contacts ({total})</CardTitle>
        </CardHeader>
        <CardContent className="p-0">
          {items.length === 0 ? (
            <p className="p-6 text-sm text-muted-foreground">No contacts recorded{filter ? ` with status "${filter}"` : ""}.</p>
          ) : (
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b text-left text-xs text-muted-foreground">
                  <th className="py-2 pl-6 font-medium">Name</th>
                  <th className="font-medium">Role</th>
                  <th className="font-medium">Company</th>
                  <th className="font-medium">Email</th>
                  <th className="font-medium">Email status</th>
                  <th className="font-medium">Confidence</th>
                  <th className="font-medium">Review</th>
                  <th className="font-medium">Added</th>
                  {canEdit && <th className="pr-6 font-medium">Actions</th>}
                </tr>
              </thead>
              <tbody>
                {items.map((c) => (
                  <tr key={c.id} className="border-b align-top last:border-0">
                    <td className="py-2 pl-6">
                      <div className="font-medium">{c.fullName}</div>
                      {c.profileUrl && (
                        <a href={c.profileUrl} target="_blank" rel="noreferrer" className="text-xs text-primary hover:underline">profile ↗</a>
                      )}
                    </td>
                    <td className="pr-3">
                      <div>{c.role ?? "—"}</div>
                      {c.department && <div className="text-xs text-muted-foreground">{c.department}</div>}
                    </td>
                    <td className="pr-3">
                      <Link href={`/companies/${c.companyId}`} className="text-primary hover:underline">
                        {c.companyName ?? "—"}
                      </Link>
                    </td>
                    <td className="pr-3 text-xs">{c.email ?? "—"}</td>
                    <td className="pr-3">
                      <Badge variant={emailBadgeVariant(c.emailStatus)}>{c.emailStatus}</Badge>
                      {c.discoveredBy && (
                        <div className="mt-0.5 text-[10px] text-muted-foreground">via {c.discoveredBy}</div>
                      )}
                    </td>
                    <td className="pr-3 text-xs">{c.confidence ?? "—"}</td>
                    <td className="pr-3">
                      <Badge variant={c.reviewStatus === "approved" ? "success" : c.reviewStatus === "rejected" ? "destructive" : "warning"}>
                        {c.reviewStatus}
                      </Badge>
                    </td>
                    <td className="whitespace-nowrap pr-3 text-xs">{formatDate(c.createdAt)}</td>
                    {canEdit && (
                      <td className="whitespace-nowrap pr-6">
                        <div className="flex gap-1">
                          {c.reviewStatus === "pending" && (
                            <>
                              <form action={reviewAction.bind(null, c.id, "approved")}>
                                <Button size="sm" variant="outline">Approve</Button>
                              </form>
                              <form action={reviewAction.bind(null, c.id, "rejected")}>
                                <Button size="sm" variant="ghost">Reject</Button>
                              </form>
                            </>
                          )}
                          {canVerify && c.email && (c.emailStatus === "found" || c.emailStatus === "generated") && (
                            <form action={verifyAction.bind(null, c.id)}>
                              <Button size="sm" variant="ghost">Verify</Button>
                            </form>
                          )}
                        </div>
                      </td>
                    )}
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
