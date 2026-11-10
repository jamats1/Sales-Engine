import Link from "next/link";
import { requireAppContext } from "@/server/guard";
import { logoutAction, switchBrandAction } from "@/server/actions";
import { Button } from "@/components/ui/button";
import {
  LayoutDashboard, Building2, Radar, Globe2, ClipboardCheck, Settings, LogOut,
  Target, Activity, Users, Plug, Gavel, Briefcase, Trophy, Factory, Store,
} from "lucide-react";

const NAV = [
  { href: "/dashboard", label: "Dashboard", icon: LayoutDashboard },
  { href: "/companies", label: "Companies", icon: Building2 },
  { href: "/pipeline", label: "Pipeline", icon: Briefcase },
  { href: "/awards", label: "Awards", icon: Trophy },
  { href: "/matching", label: "Matching", icon: Factory },
  { href: "/procurement", label: "Procurement", icon: Gavel },
  { href: "/segments", label: "ICP Segments", icon: Target },
  { href: "/signals", label: "Signals", icon: Activity },
  { href: "/contacts", label: "Contacts", icon: Users },
  { href: "/discovery", label: "Discovery Jobs", icon: Radar },
  { href: "/sources", label: "Sources", icon: Globe2 },
  { href: "/review", label: "Review Queue", icon: ClipboardCheck },
  { href: "/settings", label: "Settings", icon: Settings },
  { href: "/settings/providers", label: "Providers", icon: Plug },
];

export default async function AppLayout({ children }: { children: React.ReactNode }) {
  const ctx = await requireAppContext();
  return (
    <div className="flex min-h-screen">
      <aside className="flex w-60 flex-col border-r bg-card">
        <div className="border-b p-4">
          <div className="text-sm font-semibold">AI SALES</div>
          <div className="text-xs text-muted-foreground">Global Commercial Intelligence</div>
        </div>
        <div className="border-b p-3">
          <form action={switchBrandAction}>
            <label className="mb-1 block text-xs font-medium text-muted-foreground">Business workspace</label>
            <div className="flex gap-2">
              <select
                name="brandId"
                defaultValue={ctx.brand.id}
                className="h-9 w-full rounded-md border border-input bg-background px-2 text-sm"
              >
                {ctx.brands.map((b) => (
                  <option key={b.id} value={b.id}>
                    {b.name}
                  </option>
                ))}
              </select>
              <Button type="submit" variant="outline" size="sm" className="h-9">Switch</Button>
            </div>
          </form>
          <div className="mt-1 text-xs text-muted-foreground">
            Role: <span className="font-medium">{ctx.brand.role}</span>
          </div>
        </div>
        <nav className="flex-1 space-y-1 p-3">
          {NAV.map(({ href, label, icon: Icon }) => (
            <Link
              key={href}
              href={href}
              className="flex items-center gap-2 rounded-md px-3 py-2 text-sm text-foreground/80 hover:bg-accent hover:text-foreground"
            >
              <Icon className="h-4 w-4" />
              {label}
            </Link>
          ))}
          {ctx.brand.role === "admin" && (
            <Link
              href="/settings/businesses"
              className="flex items-center gap-2 rounded-md px-3 py-2 text-sm text-foreground/80 hover:bg-accent hover:text-foreground"
            >
              <Store className="h-4 w-4" />
              Businesses
            </Link>
          )}
        </nav>
        <div className="border-t p-3">
          <div className="mb-2 truncate text-xs text-muted-foreground">{ctx.user.email}</div>
          <form action={logoutAction}>
            <Button variant="ghost" size="sm" className="w-full justify-start">
              <LogOut className="h-4 w-4" /> Sign out
            </Button>
          </form>
        </div>
      </aside>
      <main className="flex-1 overflow-y-auto bg-muted/30 p-6">{children}</main>
    </div>
  );
}
