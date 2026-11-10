import { requireAppContext } from "@/server/guard";
import { getRepository } from "@/server/db";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { formatDate } from "@/lib/utils";
import { AddSuppressionForm, RemoveSuppressionButton } from "./suppression-client";

export const dynamic = "force-dynamic";

export default async function SuppressionPage({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const ctx = await requireAppContext();
  const sp = await searchParams;
  const q = sp.q ?? "";
  const { items, total } = await getRepository().listSuppressions(ctx.brand.id, { q, limit: 100 });
  const isAdmin = ctx.brand.role === "admin";

  return (
    <div className="space-y-5">
      <div>
        <h1 className="text-xl font-semibold tracking-tight">Suppression List</h1>
        <p className="text-sm text-muted-foreground">
          {total} address(es) excluded from all campaigns in {ctx.brand.name}. Checked immediately before every send.
        </p>
      </div>

      <Card>
        <CardHeader className="border-b px-5 py-3">
          <CardTitle className="text-sm font-semibold">Suppressed addresses</CardTitle>
          <CardDescription>Unsubscribes, hard bounces, complaints and manual blocks</CardDescription>
        </CardHeader>
        <CardContent className="space-y-4 p-5">
          {isAdmin && <AddSuppressionForm />}
          {items.length === 0 ? (
            <p className="text-sm text-muted-foreground">No suppressed addresses. Good — keep it that way.</p>
          ) : (
            <div className="overflow-x-auto">
              <table className="data-table">
                <thead>
                  <tr><th>Email</th><th>Domain</th><th>Reason</th><th>Source</th><th>Added</th>{isAdmin && <th className="text-right">Remove</th>}</tr>
                </thead>
                <tbody>
                  {items.map((s) => (
                    <tr key={s.id}>
                      <td className="font-medium">{s.emailAddress}</td>
                      <td className="text-muted-foreground">{s.domain ?? "—"}</td>
                      <td><Badge variant={s.reason === "complaint" || s.reason === "hard_bounce" ? "destructive" : s.reason === "unsubscribe" ? "warning" : "muted"}>{s.reason.replace("_", " ")}</Badge></td>
                      <td className="text-muted-foreground">{s.source}</td>
                      <td className="text-muted-foreground">{formatDate(s.createdAt)}</td>
                      {isAdmin && <td className="text-right"><RemoveSuppressionButton id={s.id} /></td>}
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
