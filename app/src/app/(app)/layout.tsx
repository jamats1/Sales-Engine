import { requireAppContext } from "@/server/guard";
import { getRepository } from "@/server/db";
import { logoutAction, switchBrandAction } from "@/server/actions";
import { AppShell } from "@/components/app-shell";
import { isOutboundSendingEnabled } from "@/server/email/outbound-mode";

export default async function AppLayout({ children }: { children: React.ReactNode }) {
  const ctx = await requireAppContext();
  const unreadCount = await getRepository().countUnreadThreads(ctx.brand.id);
  return (
    <AppShell
      user={{ name: ctx.user.name, email: ctx.user.email }}
      brands={ctx.brands.map((b) => ({ id: b.id, name: b.name }))}
      activeBrandId={ctx.brand.id}
      activeBrandName={ctx.brand.name}
      isAdmin={ctx.brand.role === "admin"}
      switchBrandAction={switchBrandAction}
      logoutAction={logoutAction}
      unreadCount={unreadCount}
      outboundSendingEnabled={isOutboundSendingEnabled()}
    >
      {children}
    </AppShell>
  );
}
