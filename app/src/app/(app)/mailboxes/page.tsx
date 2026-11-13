import { requireAppContext } from "@/server/guard";
import { getRepository } from "@/server/db";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { dnsInstructions } from "@/server/email/dns";
import { AddDomainForm, VerifyDomainButton } from "./domain-actions";
import { MailboxRow, AddMailboxForm } from "./mailbox-client";
import { computeSyncState, formatRelative } from "./sync-status";
import { Mail } from "lucide-react";

export const dynamic = "force-dynamic";

const STATUS_VARIANT: Record<string, "success" | "warning" | "destructive" | "muted"> = {
  active: "success", paused: "warning", disconnected: "destructive",
  ok: "success", degraded: "warning", error: "destructive", untested: "muted",
};

export default async function MailboxesPage() {
  const ctx = await requireAppContext();
  const repo = getRepository();
  const [mailboxes, domains] = await Promise.all([
    repo.listMailboxes(ctx.brand.id),
    repo.listDomains(ctx.brand.id),
  ]);
  const isAdmin = ctx.brand.role === "admin";

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-sky-500/15 shadow-sm">
            <Mail className="h-5 w-5 text-sky-400" />
          </span>
          <div>
            <h1 className="text-xl font-semibold tracking-tight">Mailboxes & Domains</h1>
            <p className="text-sm text-muted-foreground">
              <span className="font-medium tabular-nums">{mailboxes.length}</span> mailbox{mailboxes.length === 1 ? "" : "es"} in <span className="font-medium">{ctx.brand.name}</span>
            </p>
          </div>
        </div>
      </div>

      <Card>
        <CardHeader className="border-b px-5 py-3">
          <CardTitle className="text-sm font-semibold">Connected mailboxes ({mailboxes.length})</CardTitle>
          <CardDescription>SMTP/IMAP, Gmail, Microsoft 365, and email API providers</CardDescription>
        </CardHeader>
        <CardContent className="p-0">
          {mailboxes.length === 0 ? (
            <p className="p-5 text-sm text-muted-foreground">
              No mailboxes yet — connect your first sending account below.
            </p>
          ) : (
            <div className="overflow-x-auto p-2">
              <table className="data-table">
                <thead>
                  <tr>
                    <th className="pl-3">Mailbox</th>
                    <th>Provider</th>
                    <th>Sending</th>
                    <th>Health</th>
                    <th>Sync</th>
                    <th className="text-right">Daily / hourly</th>
                    <th className="text-right">Bounces / complaints</th>
                    <th className="pr-3 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {mailboxes.map((m) => (
                    <MailboxRow
                      key={m.id} mailbox={m} isAdmin={isAdmin}
                      syncState={computeSyncState(m)} lastSyncRelative={formatRelative(m.lastSyncAt)}
                    />
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </CardContent>
      </Card>

      {isAdmin && (
        <div className="grid gap-4 xl:grid-cols-2">
          <Card>
            <CardHeader className="border-b px-5 py-3">
              <CardTitle className="text-sm font-semibold">Connect a mailbox</CardTitle>
              <CardDescription>
                Gmail/Microsoft: paste a refresh token (OAuth app flow ships with provider registration).
                SES: access key id + secret.
              </CardDescription>
            </CardHeader>
            <CardContent className="p-5">
              <AddMailboxForm />
            </CardContent>
          </Card>

          <Card>
            <CardHeader className="border-b px-5 py-3">
              <CardTitle className="text-sm font-semibold">Sending domains ({domains.length})</CardTitle>
              <CardDescription>DNS is only read and verified here — never modified.</CardDescription>
            </CardHeader>
            <CardContent className="space-y-4 p-5">
              <AddDomainForm />
              {domains.length > 0 && (
                <div className="overflow-x-auto">
                  <table className="data-table">
                    <thead>
                      <tr><th>Domain</th><th>SPF</th><th>DKIM</th><th>DMARC</th><th>Verified</th><th className="text-right">Check</th></tr>
                    </thead>
                    <tbody>
                      {domains.map((d) => (
                        <tr key={d.id}>
                          <td className="font-medium">{d.domain}</td>
                          <td><Badge variant={STATUS_VARIANT[d.spfStatus] ?? "muted"}>{d.spfStatus}</Badge></td>
                          <td><Badge variant={STATUS_VARIANT[d.dkimStatus] ?? "muted"}>{d.dkimStatus}</Badge></td>
                          <td><Badge variant={STATUS_VARIANT[d.dmarcStatus] ?? "muted"}>{d.dmarcStatus}</Badge></td>
                          <td>{d.verified ? <Badge variant="success">yes</Badge> : <Badge variant="muted">no</Badge>}</td>
                          <td className="text-right"><VerifyDomainButton domainId={d.id} /></td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
              {domains.length > 0 && (
                <details className="text-sm">
                  <summary className="cursor-pointer font-medium text-muted-foreground">DNS setup instructions</summary>
                  <div className="mt-2 overflow-x-auto">
                    <table className="data-table">
                      <thead><tr><th>Record</th><th>Type</th><th>Host</th><th>Value</th></tr></thead>
                      <tbody>
                        {dnsInstructions(domains[0]!.domain).map((i) => (
                          <tr key={i.record}>
                            <td className="font-medium">{i.record}</td>
                            <td>{i.type}</td>
                            <td className="text-muted-foreground">{i.host}</td>
                            <td className="font-mono text-xs">{i.value}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </details>
              )}
            </CardContent>
          </Card>
        </div>
      )}
    </div>
  );
}
