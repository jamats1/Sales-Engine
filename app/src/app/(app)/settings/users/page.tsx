import { requireAppContext } from "@/server/guard";
import { getRepository } from "@/server/db";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { isAllowlistActive } from "@/server/auth/allowlist";
import { TeamAccessPanel } from "./users-client";

export const dynamic = "force-dynamic";

export default async function TeamAccessPage() {
  const ctx = await requireAppContext();
  const isAdmin = ctx.brand.role === "admin";
  const members = await getRepository().listBrandMembers(ctx.brand.id);
  const allowlistActive = isAllowlistActive();

  return (
    <div className="space-y-5">
      <div>
        <h1 className="text-xl font-semibold">Team &amp; Access — {ctx.brand.name}</h1>
        <p className="text-sm text-muted-foreground">
          Who can sign in to this business, and what they can do once they&apos;re in.
        </p>
      </div>

      {allowlistActive && (
        <Card className="border-amber-500/30 bg-amber-500/5">
          <CardContent className="py-3 text-sm">
            <span className="font-medium">One extra step for a brand-new person:</span> this server only
            lets in email addresses on its own private allow-list — adding someone here gives them a
            role in this business, but they still can&apos;t sign in until their email is also added to that
            server-side list. That&apos;s a server configuration change, not something this page can do on
            its own — ask whoever manages the server to add it.
          </CardContent>
        </Card>
      )}

      <Card>
        <CardHeader>
          <CardTitle>People with access</CardTitle>
          <CardDescription>
            Role changes and removals apply to this business only — not any other business the same
            person may belong to. If adding someone whose email is already a user elsewhere in this
            app, leave the password blank — they&apos;ll just get access to this business too.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <TeamAccessPanel initialMembers={members} isAdmin={isAdmin} currentUserId={ctx.user.id} />
        </CardContent>
      </Card>
    </div>
  );
}
