"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useState, type ReactNode } from "react";
import * as Popover from "@radix-ui/react-popover";
import {
  Activity, AlertTriangle, Ban, BarChart3, Building2, Briefcase, CalendarClock, ChevronDown, ClipboardCheck,
  Factory, Gavel, Globe2, Inbox as InboxIcon, LayoutDashboard, LogOut, Mail, Menu, Monitor,
  Moon, PanelLeftClose, PanelLeftOpen, Plug, Radar, Radio, Send, Settings, Sun, Target, Trophy,
  Users, FolderKanban, UserCog, BookOpen,
} from "lucide-react";
import { cn } from "@/lib/utils";
import { getTheme, setTheme } from "@/components/theme-switcher";
import { Avatar } from "@/components/avatar";

interface NavEntry {
  href?: string;
  label: string;
  icon: typeof Settings;
  soon?: boolean;
  adminOnly?: boolean;
}

const NAV: { group: string; items: NavEntry[] }[] = [
  {
    group: "Workspace",
    items: [
      { href: "/dashboard", label: "Dashboard", icon: LayoutDashboard },
      { href: "/inbox", label: "Inbox", icon: Mail },
      { href: "/sent", label: "Sent", icon: Send },
      { href: "/campaigns", label: "Campaigns", icon: Radio },
      { href: "/companies", label: "Companies", icon: Building2 },
      { href: "/contacts", label: "Contacts", icon: Users },
      { href: "/pipeline", label: "Pipeline", icon: Briefcase },
      { href: "/review", label: "Review Queue", icon: ClipboardCheck },
    ],
  },
  {
    group: "Intelligence",
    items: [
      { href: "/segments", label: "Targeting", icon: Target },
      { href: "/discovery", label: "Discovery", icon: Radar },
      { href: "/signals", label: "Signals", icon: Activity },
      { href: "/awards", label: "Awards", icon: Trophy },
      { href: "/matching", label: "Matching", icon: Factory },
      { href: "/procurement", label: "Procurement", icon: Gavel },
      { href: "/sources", label: "Sources", icon: Globe2 },
    ],
  },
  {
    group: "Setup",
    items: [
      { href: "/settings/businesses", label: "Project Scope", icon: FolderKanban, adminOnly: true },
      { href: "/settings/users", label: "Team & Access", icon: UserCog },
      { href: "/settings/catalogs", label: "Catalog Links", icon: BookOpen },
      { href: "/mailboxes", label: "Mailboxes & Domains", icon: InboxIcon },
      { href: "/schedule", label: "Sending Schedule", icon: CalendarClock },
      { href: "/settings/providers", label: "Integrations", icon: Plug },
      { href: "/suppression", label: "Suppression List", icon: Ban },
      { label: "Channels", icon: Radio, soon: true },
    ],
  },
  {
    group: "Management",
    items: [
      { href: "/analytics", label: "Analytics", icon: BarChart3 },
      { href: "/settings", label: "Settings", icon: Settings },
    ],
  },
];

const TITLES: [RegExp, string][] = [
  [/^\/dashboard$/, "Dashboard"],
  [/^\/companies$/, "Companies"],
  [/^\/companies\/.+/, "Company profile"],
  [/^\/contacts$/, "Contacts"],
  [/^\/pipeline$/, "Commercial pipeline"],
  [/^\/pipeline\/new$/, "New opportunity"],
  [/^\/pipeline\/.+/, "Opportunity workspace"],
  [/^\/review$/, "Review queue"],
  [/^\/inbox(\/.*)?$/, "Inbox"],
  [/^\/sent$/, "Sent"],
  [/^\/segments$/, "Targeting"],
  [/^\/discovery$/, "Discovery jobs"],
  [/^\/signals$/, "Signals"],
  [/^\/awards$/, "Award intelligence"],
  [/^\/matching$/, "Supplier matching"],
  [/^\/procurement$/, "Procurement intelligence"],
  [/^\/sources$/, "Sources"],
  [/^\/settings\/businesses$/, "Project scope"],
  [/^\/settings\/businesses\/.+/, "Business profile"],
  [/^\/settings\/providers$/, "Integrations"],
  [/^\/settings$/, "Settings"],
];

function pageTitle(pathname: string): string {
  for (const [re, title] of TITLES) if (re.test(pathname)) return title;
  return "AI Sales";
}

export function AppShell({
  user,
  brands,
  activeBrandId,
  activeBrandName,
  isAdmin,
  switchBrandAction,
  logoutAction,
  unreadCount = 0,
  outboundSendingEnabled = true,
  children,
}: {
  user: { name: string | null; email: string };
  brands: { id: string; name: string }[];
  activeBrandId: string;
  activeBrandName: string;
  isAdmin: boolean;
  switchBrandAction: (formData: FormData) => Promise<void>;
  logoutAction: () => Promise<void>;
  unreadCount?: number;
  outboundSendingEnabled?: boolean;
  children: ReactNode;
}) {
  const pathname = usePathname();
  const [collapsed, setCollapsed] = useState(false);
  const [mobileOpen, setMobileOpen] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const [activeTheme, setActiveTheme] = useState<"light" | "dark" | "system">("system");
  const [switchingBrand, setSwitchingBrand] = useState(false);

  useEffect(() => {
    setActiveTheme(getTheme());
  }, []);

  useEffect(() => {
    try {
      setCollapsed(localStorage.getItem("ai-sales-sidebar") === "collapsed");
    } catch {
      /* ignore */
    }
  }, []);

  useEffect(() => setMobileOpen(false), [pathname]);

  const toggleCollapsed = () => {
    setCollapsed((c) => {
      try {
        localStorage.setItem("ai-sales-sidebar", c ? "expanded" : "collapsed");
      } catch {
        /* ignore */
      }
      return !c;
    });
  };

  const sidebar = (
    <div className="flex h-full flex-col">
      <div className="flex h-14 items-center justify-between border-b px-4">
        {!collapsed && <span className="text-[15px] font-bold tracking-tight">AI SALES</span>}
        <button
          type="button"
          onClick={toggleCollapsed}
          aria-label={collapsed ? "Expand sidebar" : "Collapse sidebar"}
          className="rounded-md p-1.5 text-muted-foreground hover:bg-accent hover:text-foreground"
        >
          {collapsed ? <PanelLeftOpen className="h-4 w-4" /> : <PanelLeftClose className="h-4 w-4" />}
        </button>
      </div>

      <div className={cn("border-b px-3 py-3", collapsed && "px-2")}>
        {collapsed ? (
          <div className="flex justify-center" title={activeBrandName}>
            <Avatar name={activeBrandName} size="sm" />
          </div>
        ) : (
          <div className="rounded-lg border bg-secondary/50 p-2.5">
            <div className="mb-2 flex items-center gap-2">
              <Avatar name={activeBrandName} size="sm" />
              <span className="truncate text-[13px] font-semibold">{activeBrandName}</span>
            </div>
            <form action={switchBrandAction}>
              <label className="mb-1 block text-[10.5px] font-medium uppercase tracking-wide text-muted-foreground/70">Business workspace</label>
              <select
                name="brandId"
                defaultValue={activeBrandId}
                disabled={switchingBrand}
                onChange={(e) => {
                  setSwitchingBrand(true);
                  e.currentTarget.form?.requestSubmit();
                }}
                aria-label="Switch business workspace"
                className="h-8 w-full rounded-md border border-input bg-background px-2 text-[12.5px] disabled:opacity-60"
              >
                {brands.map((b) => (
                  <option key={b.id} value={b.id}>{b.name}</option>
                ))}
              </select>
            </form>
            {isAdmin && (
              <Link
                href="/settings/businesses"
                className="mt-1.5 block text-center text-[11px] font-medium text-primary hover:underline"
              >
                + Add business
              </Link>
            )}
          </div>
        )}
      </div>

      <nav className="flex-1 overflow-y-auto scrollbar-thin pb-3">
        {NAV.map(({ group, items }) => (
          <div key={group}>
            <div className="nav-group-label">{group}</div>
            {items
              .filter((i) => !i.adminOnly || isAdmin)
              .map((item) =>
                item.soon || !item.href ? (
                  <div key={item.label} className="nav-item" data-soon="true" aria-disabled="true" title="Coming soon">
                    <item.icon className="nav-icon" />
                    {!collapsed && (
                      <>
                        <span className="flex-1">{item.label}</span>
                        <span className="rounded-full bg-muted px-1.5 py-0.5 text-[10px] font-medium text-muted-foreground">
                          Soon
                        </span>
                      </>
                    )}
                  </div>
                ) : (
                  <Link
                    key={item.href}
                    href={item.href}
                    className="nav-item"
                    data-active={pathname === item.href || pathname.startsWith(item.href + "/")}
                    title={item.label}
                  >
                    <item.icon className="nav-icon" />
                    {!collapsed && <span className="flex-1">{item.label}</span>}
                    {item.href === "/inbox" && unreadCount > 0 && (
                      <span className="rounded-full bg-primary px-1.5 py-0.5 text-[10px] font-semibold text-primary-foreground">
                        {unreadCount > 99 ? "99+" : unreadCount}
                      </span>
                    )}
                  </Link>
                ),
              )}
          </div>
        ))}
      </nav>

      <div className="border-t p-2">
        <Popover.Root open={menuOpen} onOpenChange={setMenuOpen}>
          <Popover.Trigger asChild>
            <button
              type="button"
              className="flex w-full items-center gap-2.5 rounded-md px-2 py-2 text-left hover:bg-accent"
            >
              <Avatar name={user.name} email={user.email} size="md" />
              {!collapsed && (
                <>
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-[13px] font-medium">{user.name ?? user.email}</span>
                    <span className="block truncate text-[11px] text-muted-foreground">{user.email}</span>
                  </span>
                  <ChevronDown className="h-3.5 w-3.5 shrink-0 text-muted-foreground" />
                </>
              )}
            </button>
          </Popover.Trigger>
          <Popover.Portal>
            <Popover.Content
              side="top"
              align="start"
              sideOffset={8}
              collisionPadding={12}
              className="z-50 w-72 rounded-md border bg-card p-2 shadow-lg outline-none"
            >
              <div className="px-2 py-1.5">
                <div className="text-[13px] font-medium">{user.name ?? user.email}</div>
                <div className="truncate text-[11px] text-muted-foreground">{user.email}</div>
              </div>
              <div className="my-1.5 border-t" />
              <Link href="/settings" onClick={() => setMenuOpen(false)} className="nav-item !mx-0">My Profile</Link>
              <Link href="/settings" onClick={() => setMenuOpen(false)} className="nav-item !mx-0">Preferences</Link>
              <div className="flex items-center justify-between gap-3 px-2 py-2">
                <span className="text-[12px] font-medium text-muted-foreground">Theme</span>
                <div className="inline-flex gap-1">
                  {([
                    { value: "light" as const, Icon: Sun, label: "Light" },
                    { value: "dark" as const, Icon: Moon, label: "Dark" },
                    { value: "system" as const, Icon: Monitor, label: "System" },
                  ]).map(({ value, Icon, label }) => (
                    <button
                      key={value}
                      type="button"
                      title={label}
                      aria-label={`${label} theme`}
                      onClick={() => {
                        setActiveTheme(value);
                        setTheme(value);
                      }}
                      className={cn(
                        "flex h-7 w-7 items-center justify-center rounded-md transition-colors",
                        activeTheme === value
                          ? "bg-primary/15 text-primary"
                          : "text-muted-foreground hover:bg-accent hover:text-foreground",
                      )}
                    >
                      <Icon className="h-3.5 w-3.5" />
                    </button>
                  ))}
                </div>
              </div>
              <div className="my-1.5 border-t" />
              <form action={logoutAction}>
                <button
                  type="submit"
                  className="nav-item !mx-0 w-full text-left text-destructive hover:text-destructive"
                >
                  <LogOut className="nav-icon" /> Sign out
                </button>
              </form>
            </Popover.Content>
          </Popover.Portal>
        </Popover.Root>
      </div>
    </div>
  );

  const title = pageTitle(pathname);

  return (
    <div className="min-h-screen">
      {/* Desktop sidebar */}
      <aside className="shell-sidebar hidden lg:block" data-collapsed={collapsed}>
        {sidebar}
      </aside>

      {/* Mobile drawer */}
      {mobileOpen && (
        <div className="fixed inset-0 z-50 lg:hidden">
          <div className="absolute inset-0 bg-black/40" onClick={() => setMobileOpen(false)} aria-hidden="true" />
          <aside className="absolute inset-y-0 left-0 w-64 bg-card">{sidebar}</aside>
        </div>
      )}

      <div className={cn("flex min-h-screen flex-col transition-[padding] duration-200", collapsed ? "lg:pl-16" : "lg:pl-60")}>
        <header className="sticky top-0 z-30 flex h-14 items-center gap-3 border-b bg-background/80 px-4 backdrop-blur">
          <button
            type="button"
            className="rounded-md p-1.5 text-muted-foreground hover:bg-accent hover:text-foreground lg:hidden"
            onClick={() => setMobileOpen(true)}
            aria-label="Open navigation"
          >
            <Menu className="h-4 w-4" />
          </button>
          <nav className="flex items-center gap-1.5 text-sm">
            <Link href="/dashboard" className="text-muted-foreground hover:text-foreground">Home</Link>
            <span className="text-muted-foreground/50">›</span>
            <span className="font-medium">{title}</span>
          </nav>
          <div className="ml-auto flex items-center gap-2">
            <span className="hidden rounded-full border bg-card px-2.5 py-1 text-xs font-medium text-muted-foreground sm:inline">
              {activeBrandName}
            </span>
          </div>
        </header>

        {!outboundSendingEnabled && (
          <div
            role="status"
            className="flex items-start gap-2 border-b border-amber-500/30 bg-amber-500/10 px-4 py-2 text-[12px] text-amber-700 dark:text-amber-300"
          >
            <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
            <p>
              <span className="font-semibold">Vercel-only recovery mode:</span> outbound email is paused.
              Existing inbox history is viewable, but replies, forwards, campaign launches, and background mail sync
              are disabled until the worker host is restored.
            </p>
          </div>
        )}

        <main className="min-w-0 flex-1 p-4 sm:p-6">{children}</main>
      </div>
    </div>
  );
}
