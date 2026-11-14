"use client";

import { useActionState, useEffect, useState, useTransition } from "react";
import { addUserToBrandAction, changeUserRoleAction, removeUserFromBrandAction } from "@/server/user-actions";
import type { BrandRole } from "@/server/db/types";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";

const ROLES: BrandRole[] = ["admin", "researcher", "sales"];
const ROLE_VARIANT: Record<BrandRole, "success" | "warning" | "muted"> = {
  admin: "success", researcher: "muted", sales: "warning",
};

type Member = { userId: string; email: string; name: string | null; role: BrandRole };

/**
 * Owns the member list as local state, shared by the table and the add-user
 * form below it. Each action updates this state directly from what the
 * server just told us it did, rather than depending on revalidatePath plus
 * a soft client refresh to re-render this already-mounted list - confirmed
 * via real browser testing that the latter does not reliably happen in time
 * (the server write itself was always correct; only the already-open page's
 * own list silently failed to catch up without a hard reload). This is also
 * simply faster for the person using it - no round trip wait before they
 * see the row change.
 */
export function TeamAccessPanel({ initialMembers, isAdmin, currentUserId }: {
  initialMembers: Member[]; isAdmin: boolean; currentUserId: string;
}) {
  const [members, setMembers] = useState(initialMembers);
  const [pending, startTransition] = useTransition();
  const [rowError, setRowError] = useState<{ userId: string; message: string } | null>(null);
  const [addState, addFormAction, addPending] = useActionState(addUserToBrandAction, { error: null as string | null });

  useEffect(() => {
    if (addState.member) setMembers((prev) => [...prev, addState.member!]);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [addState.member]);

  return (
    <div className="space-y-5">
      <div className="overflow-x-auto">
        <p className="mb-2 text-sm font-medium">{members.length} {members.length === 1 ? "person" : "people"}</p>
        <table className="data-table">
          <thead>
            <tr>
              <th>Person</th>
              <th>Role</th>
              {isAdmin && <th className="pr-3 text-right">Actions</th>}
            </tr>
          </thead>
          <tbody>
            {members.map((m) => (
              <tr key={m.userId}>
                <td>
                  <div className="font-medium">{m.name ?? m.email}</div>
                  {m.name && <div className="text-xs text-muted-foreground">{m.email}</div>}
                  {m.userId === currentUserId && <Badge variant="muted" className="mt-1">you</Badge>}
                </td>
                <td>
                  {isAdmin ? (
                    <select
                      defaultValue={m.role}
                      disabled={pending}
                      className="h-8 rounded-md border border-input bg-background px-2 text-sm"
                      onChange={(e) => {
                        const role = e.target.value as BrandRole;
                        setRowError(null);
                        startTransition(async () => {
                          const r = await changeUserRoleAction(m.userId, role);
                          if (r.error) { setRowError({ userId: m.userId, message: r.error }); e.target.value = m.role; return; }
                          setMembers((prev) => prev.map((x) => (x.userId === m.userId ? { ...x, role } : x)));
                        });
                      }}
                    >
                      {ROLES.map((r) => <option key={r} value={r}>{r}</option>)}
                    </select>
                  ) : (
                    <Badge variant={ROLE_VARIANT[m.role]}>{m.role}</Badge>
                  )}
                </td>
                {isAdmin && (
                  <td className="pr-3 text-right">
                    <Button
                      variant="ghost" size="sm" className="text-destructive" disabled={pending}
                      onClick={() => {
                        if (!confirm(`Remove ${m.email} from this business? They keep access to any other business they're part of.`)) return;
                        setRowError(null);
                        startTransition(async () => {
                          const r = await removeUserFromBrandAction(m.userId);
                          if (r.error) { setRowError({ userId: m.userId, message: r.error }); return; }
                          setMembers((prev) => prev.filter((x) => x.userId !== m.userId));
                        });
                      }}
                    >Remove</Button>
                    {rowError?.userId === m.userId && (
                      <div className="mt-1 text-xs text-destructive">{rowError.message}</div>
                    )}
                  </td>
                )}
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {isAdmin && (
        <form action={addFormAction} className="grid gap-3 border-t pt-4 lg:grid-cols-2">
          <p className="text-sm font-medium lg:col-span-2">Add someone</p>
          <div className="space-y-1">
            <label className="text-xs font-medium">Email *</label>
            <Input name="email" type="email" required placeholder="name@company.com" />
          </div>
          <div className="space-y-1">
            <label className="text-xs font-medium">Name</label>
            <Input name="name" placeholder="Shown instead of their email" />
          </div>
          <div className="space-y-1">
            <label className="text-xs font-medium">Initial password</label>
            <Input name="password" type="password" autoComplete="new-password" placeholder="Leave blank if they already have an account" />
          </div>
          <div className="space-y-1">
            <label className="text-xs font-medium">Role *</label>
            <select name="role" defaultValue="researcher" className="h-9 w-full rounded-md border border-input bg-background px-2 text-sm">
              {ROLES.map((r) => <option key={r} value={r}>{r}</option>)}
            </select>
          </div>
          <div className="flex items-center gap-3 lg:col-span-2">
            <Button type="submit" disabled={addPending}>{addPending ? "Adding…" : "Add to this business"}</Button>
            {addState.error && <p className="text-sm text-destructive">{addState.error}</p>}
            {!addState.error && addState.created && (
              <p className="text-sm text-muted-foreground">
                Account created. Share the password you just set with them directly — it isn&apos;t shown again here.
              </p>
            )}
          </div>
        </form>
      )}
    </div>
  );
}
