"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useState, type ReactNode } from "react";
import * as Popover from "@radix-ui/react-popover";
import {
  AlertTriangle, BarChart3, Briefcase, Building2, ChevronDown, LayoutDashboard, LogOut, Mail, Menu, Monitor,
  Moon, PanelLeftClose, PanelLeftOpen, Radar, Radio, Settings, Sun, X,
} from "lucide-react";
import { cn } from "@/lib/utils";
import { getTheme, setTheme } from "@/components/theme-switcher";
import { Avatar } from "@/components/avatar";

interface NavChild {
  href?: string;
  label: string;
  soon?: boolean;
  adminOnly?: boolean;
}

interface NavHub {
  id: string;
  label: string;
  icon: typeof Settings;
  /**
   * Direct destination for direct hubs, and the representative route used by
   * the collapsed sidebar (and tooltip link) for parent hubs.
   */
  href: string;
  children?: NavChild[];
}

/**
 * Eight workflow-oriented top-level hubs. Every one of the 24 pre-existing
 * routes stays reachable as a child (or direct hub); `Channels` remains a
 * disabled placeholder. Parent hubs are expandable; direct hubs are links.
 */
const HUBS: NavHub[] = [
  { id: "overview", label: "Overview", icon: LayoutDashboard, href: "/dashboard" },
  {
    id: "prospects",
    label: "Prospects",
    icon: Building2,
    href: "/companies",
    children: [
      { href: "/companies", label: "Companies" },
      { href: "/contacts", label: "Contacts" },
      { href: "/discovery", label: "Discovery" },
      { href: "/segments", label: "Targeting" },
      { href: "/review", label: "Review Queue" },
    ],
  },
  {
    id: "campaigns",
    label: "Campaigns",
    icon: Radio,
    href: "/campaigns",
    children: [
      { href: "/campaigns", label: "Campaigns" },
      { href: "/schedule", label: "Sending Schedule" },
    ],
  },
  {
    id: "inbox",
    label: "Inbox",
    icon: Mail,
    href: "/inbox",
    children: [
      { href: "/inbox", label: "Inbox" },
      { href: "/sent", label: "Sent" },
    ],
  },
  {
    id: "crm",
    label: "CRM",
    icon: Briefcase,
    href: "/pipeline",
    children: [
      { href: "/pipeline", label: "Pipeline" },
      { href: "/matching", label: "Supplier Matching" },
    ],
  },
  {
    id: "intelligence",
    label: "Intelligence",
    icon: Radar,
    href: "/procurement",
    children: [
      { href: "/procurement", label: "Procurement" },
      { href: "/awards", label: "Awards" },
      { href: "/signals", label: "Signals" },
      { href: "/sources", label: "Sources" },
    ],
  },
  { id: "reports", label: "Reports", icon: BarChart3, href: "/analytics" },
  {
    id: "settings",
    label: "Settings",
    icon: Settings,
    href: "/settings",
    children: [
      { href: "/settings/businesses", label: "Business Management", adminOnly: true },
      { href: "/settings/users", label: "Team & Access" },
      { href: "/settings/catalogs", label: "Catalog Links" },
      { href: "/mailboxes", label: "Mailboxes & Domains" },
      { href: "/settings/providers", label: "Integrations" },
      { href: "/suppression", label: "Suppression List" },
      { label: "Channels", soon: true },
      { href: "/settings", label: "Settings" },
    ],
  },
];

const TITLES: [RegExp, string][] = [
  [/^\/dashboard$/, "Overview"],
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
  [/^\/analytics$/, "Reports"],
  [/^\/settings\/businesses$/, "Project scope"],
  [/^\/settings\/businesses\/.+/, "Business profile"],
  [/^\/settings\/providers$/, "Integrations"],
  [/^\/settings$/, "Settings"],
];

function pageTitle(pathname: string): string {
  for (const [re, title] of TITLES) if (re.test(pathname)) return title;
  return "AI Sales";
}

/** Route is the href itself or a nested path under it. */
function pathMatches(pathname: string, href: string): boolean {
  return pathname === href || pathname.startsWith(`${href}/`);
}

/**
 * Resolve the active hub (and active child, if any). Longest child prefix
 * wins so `/settings/businesses/[id]` maps to Business Management rather than
 * the generic `/settings` child; nested routes like `/pipeline/new` and
 * `/companies/[id]` light up their parent hub and child route.
 */
function resolveActiveNav(pathname: string): { hubId: string | null; childHref: string | null } {
  let best: { hubId: string; href: string } | null = null;
  for (const hub of HUBS) {
    if (!hub.children) continue;
    for (const child of hub.children) {
      if (!child.href || !pathMatches(pathname, child.href)) continue;
      if (!best || child.href.length > best.href.length) best = { hubId: hub.id, href: child.href };
    }
  }
  if (best) return { hubId: best.hubId, childHref: best.href };
  for (const hub of HUBS) {
    if (!hub.children && pathMatches(pathname, hub.href)) return { hubId: hub.id, childHref: null };
  }
  return { hubId: null, childHref: null };
}

function UnreadBadge({ count, collapsed = false }: { count: number; collapsed?: boolean }) {
  if (count <= 0) return null;
  const display = count > 99 ? "99+" : String(count);
  if (collapsed) {
    return (
      <span
        aria-hidden="true"
        data-unread-badge={display}
        className="absolute right-0.5 top-0.5 rounded-full bg-primary px-1 text-[9px] font-semibold leading-4 text-primary-foreground"
      >
        {display}
      </span>
    );
  }
  return (
    <span
      data-unread-badge={display}
      className="rounded-full bg-primary px-1.5 py-0.5 text-[10px] font-semibold text-primary-foreground"
    >
      {display}
    </span>
  );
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

  const active = resolveActiveNav(pathname);
  const activeHubId = active.hubId;

  // Multiple hubs may stay open. The hub containing the current route starts
  // open (and is opened again whenever navigation lands on one of its children).
  const [openHubs, setOpenHubs] = useState<Set<string>>(() => {
    const initial = new Set<string>();
    const hubId = resolveActiveNav(pathname).hubId;
    const hub = hubId ? HUBS.find((h) => h.id === hubId) : null;
    if (hub?.children) initial.add(hub.id);
    return initial;
  });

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

  useEffect(() => {
    const hubId = resolveActiveNav(pathname).hubId;
    const hub = hubId ? HUBS.find((h) => h.id === hubId) : null;
    if (!hubId || !hub?.children) return;
    setOpenHubs((prev) => {
      if (prev.has(hubId)) return prev;
      const next = new Set(prev);
      next.add(hubId);
      return next;
    });
  }, [pathname]);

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

  const toggleHub = (hubId: string) => {
    setOpenHubs((prev) => {
      const next = new Set(prev);
      if (next.has(hubId)) next.delete(hubId);
      else next.add(hubId);
      return next;
    });
  };

  const renderSidebar = (isCollapsed: boolean, inDrawer = false) => (
    <div className="flex h-full flex-col">
      <div className="flex h-14 items-center justify-between border-b px-4">
        {!isCollapsed && <span className="text-[15px] font-bold tracking-tight">AI SALES</span>}
        {inDrawer ? (
          <button
            type="button"
            onClick={() => setMobileOpen(false)}
            aria-label="Close navigation"
            className="rounded-md p-1.5 text-muted-foreground hover:bg-accent hover:text-foreground"
          >
            <X className="h-4 w-4" />
          </button>
        ) : (
          <button
            type="button"
            onClick={toggleCollapsed}
            aria-label={collapsed ? "Expand sidebar" : "Collapse sidebar"}
            className="rounded-md p-1.5 text-muted-foreground hover:bg-accent hover:text-foreground"
          >
            {collapsed ? <PanelLeftOpen className="h-4 w-4" /> : <PanelLeftClose className="h-4 w-4" />}
          </button>
        )}
      </div>

      <div className={cn("border-b px-3 py-3", isCollapsed && "px-2")}>
        {isCollapsed ? (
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

      <nav
        className="flex-1 overflow-y-auto scrollbar-thin pb-3 pt-1.5"
        data-nav="sidebar"
        aria-label="Primary navigation"
      >
        {HUBS.map((hub) => {
          const isActive = activeHubId === hub.id;

          if (isCollapsed) {
            const unread = hub.id === "inbox" ? unreadCount : 0;
            const unreadLabel = unread > 99 ? "99+" : String(unread);
            const label = unread > 0 ? `${hub.label} (${unreadLabel} unread)` : hub.label;
            return (
              <Link
                key={hub.id}
                href={hub.href}
                className="nav-item"
                data-hub={hub.id}
                data-hub-active={isActive ? "true" : "false"}
                data-hub-href={hub.href}
                title={label}
                aria-label={label}
              >
                <hub.icon className="nav-icon" />
                {unread > 0 && <UnreadBadge count={unread} collapsed />}
              </Link>
            );
          }

          if (!hub.children) {
            return (
              <Link
                key={hub.id}
                href={hub.href}
                className="nav-item"
                data-hub={hub.id}
                data-hub-active={isActive ? "true" : "false"}
                data-hub-href={hub.href}
                title={hub.label}
              >
                <hub.icon className="nav-icon" />
                <span className="flex-1">{hub.label}</span>
              </Link>
            );
          }

          const open = openHubs.has(hub.id);
          const children = hub.children.filter((child) => !child.adminOnly || isAdmin);
          return (
            <div key={hub.id}>
              <button
                type="button"
                className="nav-item w-full text-left"
                data-hub={hub.id}
                data-hub-active={isActive ? "true" : "false"}
                data-hub-href={hub.href}
                aria-expanded={open}
                aria-controls={`hub-children-${hub.id}`}
                onClick={() => toggleHub(hub.id)}
                title={hub.label}
              >
                <hub.icon className="nav-icon" />
                <span className="flex-1">{hub.label}</span>
                {hub.id === "inbox" && unreadCount > 0 && !open && <UnreadBadge count={unreadCount} />}
                <ChevronDown
                  className={cn(
                    "h-3.5 w-3.5 shrink-0 text-muted-foreground/70 transition-transform duration-150",
                    open && "rotate-180",
                  )}
                  aria-hidden="true"
                />
              </button>
              <div
                id={`hub-children-${hub.id}`}
                className="nav-children space-y-0.5"
                data-hub-panel={hub.id}
                hidden={!open}
              >
                {children.map((child) =>
                  child.href ? (
                    <Link
                      key={child.href}
                      href={child.href}
                      className="nav-item !py-[6px] !pl-10 !text-[12.5px]"
                      data-active={active.childHref === child.href}
                      data-nav-child={hub.id}
                      title={child.label}
                    >
                      <span className="flex-1">{child.label}</span>
                      {child.href === "/inbox" && unreadCount > 0 && <UnreadBadge count={unreadCount} />}
                    </Link>
                  ) : (
                    <div
                      key={child.label}
                      className="nav-item !py-[6px] !pl-10 !text-[12.5px]"
                      data-soon="true"
                      aria-disabled="true"
                      title="Coming soon"
                    >
                      <span className="flex-1">{child.label}</span>
                      <span className="rounded-full bg-muted px-1.5 py-0.5 text-[10px] font-medium text-muted-foreground">
                        Soon
                      </span>
                    </div>
                  ),
                )}
              </div>
            </div>
          );
        })}
      </nav>

      <div className="border-t p-2">
        <Popover.Root open={menuOpen} onOpenChange={setMenuOpen}>
          <Popover.Trigger asChild>
            <button
              type="button"
              className="flex w-full items-center gap-2.5 rounded-md px-2 py-2 text-left hover:bg-accent"
            >
              <Avatar name={user.name} email={user.email} size="md" />
              {!isCollapsed && (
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
        {renderSidebar(collapsed)}
      </aside>

      {/* Mobile drawer — always shows the expanded hub tree so children stay reachable */}
      {mobileOpen && (
        <div className="fixed inset-0 z-50 lg:hidden">
          <div className="absolute inset-0 bg-black/40" onClick={() => setMobileOpen(false)} aria-hidden="true" />
          <aside className="absolute inset-y-0 left-0 w-64 bg-card" aria-label="Navigation drawer">
            {renderSidebar(false, true)}
          </aside>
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
