"use client";

import { useActionState, useState, useTransition } from "react";
import {
  createMailboxAction, testMailboxAction, setMailboxStatusAction, deleteMailboxAction,
} from "@/server/email-actions";
import type { EmailMailbox } from "@/server/email/types";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";

const PROVIDERS = ["smtp", "gmail", "microsoft", "resend", "sendgrid", "mailgun", "ses"] as const;

export function MailboxRow({ mailbox, isAdmin, syncState, lastSyncRelative }: {
  mailbox: EmailMailbox; isAdmin: boolean;
  syncState: { label: string; variant: "success" | "warning" | "destructive" };
  lastSyncRelative: string;
}) {
  const [testing, startTest] = useTransition();
  const [testMsg, setTestMsg] = useState<string | null>(null);
  const [, startMut] = useTransition();

  return (
    <tr>
      <td className="pl-3">
        <div className="font-medium">{mailbox.name}</div>
        <div className="text-xs text-muted-foreground">{mailbox.emailAddress}</div>
      </td>
      <td className="capitalize">{mailbox.provider.replace("_", " ")}</td>
      <td><Badge variant={mailbox.sendingStatus === "active" ? "success" : mailbox.sendingStatus === "paused" ? "warning" : "destructive"}>{mailbox.sendingStatus}</Badge></td>
      <td><Badge variant={mailbox.health === "ok" ? "success" : mailbox.health === "untested" ? "muted" : mailbox.health === "degraded" ? "warning" : "destructive"}>{mailbox.health}</Badge></td>
      <td>
        <Badge variant={syncState.variant}>{syncState.label}</Badge>
        <div className="mt-0.5 text-[11px] text-muted-foreground">
          synced {lastSyncRelative}
          {mailbox.syncBacklog > 0 && <> · {mailbox.syncBacklog} pending</>}
        </div>
      </td>
      <td className="text-right text-muted-foreground">{mailbox.dailyLimit} / {mailbox.hourlyLimit}</td>
      <td className="text-right text-muted-foreground">{mailbox.bounceCount} / {mailbox.complaintCount}</td>
      <td className="pr-3">
        {isAdmin && (
          <div className="flex items-center justify-end gap-1.5">
            <Button
              variant="outline" size="sm" disabled={testing}
              onClick={() => startTest(async () => {
                const r = await testMailboxAction(mailbox.id);
                setTestMsg(r.ok ? "Connection OK" : (r.error ?? "failed"));
              })}
            >{testing ? "…" : "Test"}</Button>
            <Button
              variant="outline" size="sm"
              onClick={() => startMut(async () => {
                await setMailboxStatusAction(mailbox.id, mailbox.sendingStatus === "active" ? "paused" : "active");
              })}
            >{mailbox.sendingStatus === "active" ? "Pause" : "Resume"}</Button>
            <Button
              variant="ghost" size="sm" className="text-destructive"
              onClick={() => {
                if (confirm(`Disconnect ${mailbox.emailAddress}? This cannot be undone.`)) {
                  startMut(async () => { await deleteMailboxAction(mailbox.id); });
                }
              }}
            >Remove</Button>
          </div>
        )}
        {testMsg && <div className="mt-1 text-right text-xs text-muted-foreground">{testMsg}</div>}
      </td>
    </tr>
  );
}

export function AddMailboxForm() {
  const [state, formAction, pending] = useActionState(createMailboxAction, { error: null as string | null });
  const [provider, setProvider] = useState<string>("smtp");
  const isSmtp = provider === "smtp";
  const isApi = ["resend", "sendgrid", "mailgun"].includes(provider);
  const isSes = provider === "ses";
  const isOAuth = ["gmail", "microsoft"].includes(provider);

  return (
    <form action={formAction} className="grid gap-3 lg:grid-cols-2">
      <input type="hidden" name="provider" value={provider} />
      <div className="space-y-1">
        <label className="field-label">Provider</label>
        <select value={provider} onChange={(e) => setProvider(e.target.value)}
          className="h-9 w-full rounded-md border border-input bg-background px-2 text-sm">
          {PROVIDERS.map((p) => <option key={p} value={p}>{p === "smtp" ? "SMTP / IMAP" : p === "ses" ? "Amazon SES (SMTP)" : p.charAt(0).toUpperCase() + p.slice(1)}</option>)}
        </select>
      </div>
      <div className="space-y-1">
        <label className="field-label">Mailbox name</label>
        <Input name="name" required placeholder="Sales main" />
      </div>
      <div className="space-y-1">
        <label className="field-label">Email address</label>
        <Input name="emailAddress" type="email" required placeholder="sales@yourcompany.com" />
      </div>
      <div className="space-y-1">
        <label className="field-label">Sending timezone</label>
        <Input name="timezone" defaultValue="UTC" placeholder="e.g. Europe/Berlin" />
      </div>

      {isSmtp && (
        <>
          <div className="space-y-1">
            <label className="field-label">SMTP host</label>
            <Input name="smtp_host" placeholder="mail.yourcompany.com" />
          </div>
          <div className="grid grid-cols-3 gap-2">
            <div className="space-y-1">
              <label className="field-label">Port</label>
              <Input name="smtp_port" type="number" defaultValue={587} />
            </div>
            <div className="col-span-2 space-y-1">
              <label className="field-label">Security</label>
              <select name="smtp_security" className="h-9 w-full rounded-md border border-input bg-background px-2 text-sm">
                <option value="starttls">STARTTLS</option>
                <option value="ssl">SSL</option>
                <option value="none">None</option>
              </select>
            </div>
          </div>
          <div className="space-y-1">
            <label className="field-label">SMTP username</label>
            <Input name="smtp_user" placeholder="defaults to email address" />
          </div>
          <div className="space-y-1">
            <label className="field-label">SMTP password / app password</label>
            <Input name="smtp_password" type="password" autoComplete="new-password" />
          </div>
          <div className="space-y-1">
            <label className="field-label">IMAP host (for inbox sync)</label>
            <Input name="imap_host" placeholder="mail.yourcompany.com" />
          </div>
          <div className="grid grid-cols-3 gap-2">
            <div className="space-y-1">
              <label className="field-label">Port</label>
              <Input name="imap_port" type="number" defaultValue={993} />
            </div>
            <div className="col-span-2 space-y-1">
              <label className="field-label">Security</label>
              <select name="imap_security" className="h-9 w-full rounded-md border border-input bg-background px-2 text-sm">
                <option value="ssl">SSL</option>
                <option value="starttls">STARTTLS</option>
                <option value="none">None</option>
              </select>
            </div>
          </div>
          <div className="space-y-1">
            <label className="field-label">IMAP username</label>
            <Input name="imap_user" placeholder="defaults to email address" />
          </div>
          <div className="space-y-1">
            <label className="field-label">IMAP password</label>
            <Input name="imap_password" type="password" autoComplete="new-password" />
          </div>
        </>
      )}

      {isApi && (
        <div className="space-y-1 lg:col-span-2">
          <label className="field-label">API key</label>
          <Input name="api_key" type="password" autoComplete="new-password" />
        </div>
      )}
      {isSes && (
        <>
          <div className="space-y-1">
            <label className="field-label">Access key id</label>
            <Input name="api_key" autoComplete="off" />
          </div>
          <div className="space-y-1">
            <label className="field-label">Secret access key</label>
            <Input name="smtp_password" type="password" autoComplete="new-password" />
          </div>
          <div className="space-y-1">
            <label className="field-label">AWS region</label>
            <Input name="region" defaultValue="eu-central-1" />
          </div>
        </>
      )}
      {isOAuth && (
        <div className="space-y-1 lg:col-span-2">
          <label className="field-label">OAuth refresh token</label>
          <Input name="api_key" type="password" autoComplete="new-password" placeholder="Refresh token from provider consent" />
        </div>
      )}

      <div className="grid grid-cols-2 gap-2 lg:col-span-2">
        <div className="space-y-1">
          <label className="field-label">Daily limit</label>
          <Input name="daily_limit" type="number" defaultValue={50} min={0} />
        </div>
        <div className="space-y-1">
          <label className="field-label">Hourly limit</label>
          <Input name="hourly_limit" type="number" defaultValue={20} min={0} />
        </div>
      </div>

      <div className="flex items-center gap-3 lg:col-span-2">
        <Button type="submit" disabled={pending}>{pending ? "Connecting…" : "Connect mailbox"}</Button>
        {state.error && <p className="text-sm text-red-600">{state.error}</p>}
        {state.id && !state.error && <p className="text-sm text-green-700">Connected.</p>}
      </div>
    </form>
  );
}
