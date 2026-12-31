"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type KeyboardEvent as ReactKeyboardEvent,
} from "react";
import { createPortal } from "react-dom";
import {
  AlertCircle,
  Briefcase,
  Building2,
  CornerDownLeft,
  FileText,
  Loader2,
  Mail,
  Search,
  Users,
  X,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { cn } from "@/lib/utils";
import {
  HUBS,
  QUICK_LINKS,
  clampSelection,
  filterStaticPages,
  flattenResultGroups,
  moveSelection,
  normalizeSearchResponse,
  type StaticSearchEntry,
  type WorkspaceSearchItem,
  type WorkspaceSearchResults,
} from "@/lib/navigation";

type IconComponent = typeof Search;

interface PaletteItem {
  id: string;
  title: string;
  subtitle: string;
  href: string;
  icon: IconComponent;
}

interface PaletteGroup {
  key: string;
  label: string;
  items: PaletteItem[];
}

type EntityStatus = "idle" | "loading" | "ready" | "error";

interface EntityState {
  query: string;
  status: EntityStatus;
  results: WorkspaceSearchResults | null;
  error: string | null;
}

const HUB_ICONS: Record<string, IconComponent> = Object.fromEntries(
  HUBS.map((hub) => [hub.id, hub.icon]),
);

const ENTITY_GROUPS: { key: keyof WorkspaceSearchResults; label: string; icon: IconComponent }[] = [
  { key: "companies", label: "Companies", icon: Building2 },
  { key: "contacts", label: "Contacts", icon: Users },
  { key: "opportunities", label: "Opportunities", icon: Briefcase },
  { key: "threads", label: "Inbox threads", icon: Mail },
];

function toPaletteItem(entry: StaticSearchEntry): PaletteItem {
  return {
    id: entry.id,
    title: entry.title,
    subtitle: entry.subtitle,
    href: entry.href,
    icon: HUB_ICONS[entry.hubId] ?? FileText,
  };
}

function optionId(index: number): string {
  return `command-palette-option-${index}`;
}

const FOCUSABLE_SELECTOR =
  'a[href]:not([tabindex="-1"]), button:not([disabled]), input:not([disabled]), textarea:not([disabled]), select:not([disabled]), [tabindex]:not([tabindex="-1"])';

/**
 * Global search / jump command palette, rendered with its own topbar trigger.
 *
 * - Ctrl/Cmd+K opens it from anywhere; Escape, backdrop click and result
 *   navigation close it; focus returns to the trigger on close.
 * - Static pages (8 hubs + 24 real routes, derived from `@/lib/navigation`)
 *   filter instantly. Workspace records come from `GET /api/search?q=` after
 *   a 200ms debounce when the trimmed query is 2+ characters, with stale
 *   requests aborted and old payloads never shown for a newer query.
 * - Keyboard: ArrowUp/Down move a single active selection across all visible
 *   groups (wrapping), Enter opens it, Home/End jump to the ends. Focus stays
 *   on the combobox input and active options are announced via
 *   aria-activedescendant; Tab is trapped inside the dialog.
 */
export function CommandPalette({ isAdmin }: { isAdmin: boolean }) {
  const pathname = usePathname();

  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [activeIndex, setActiveIndex] = useState(0);
  const [retryNonce, setRetryNonce] = useState(0);
  const [entityState, setEntityState] = useState<EntityState>({
    query: "",
    status: "idle",
    results: null,
    error: null,
  });

  const triggerRef = useRef<HTMLButtonElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const dialogRef = useRef<HTMLDivElement>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const itemRefs = useRef<Array<HTMLAnchorElement | null>>([]);
  const lastPathnameRef = useRef(pathname);

  const trimmedQuery = query.trim();

  // ── Derived groups + selection (computed on every render) ───────────────
  const entityStatus: EntityStatus =
    trimmedQuery.length < 2
      ? "idle"
      : entityState.query === trimmedQuery
        ? entityState.status
        : "loading";
  const entityResults =
    entityStatus === "ready" && entityState.query === trimmedQuery ? entityState.results : null;
  const entityError =
    entityStatus === "error" && entityState.query === trimmedQuery ? entityState.error : null;

  const staticEntries: StaticSearchEntry[] = trimmedQuery
    ? filterStaticPages(trimmedQuery, { isAdmin })
    : QUICK_LINKS;
  const groups: PaletteGroup[] = [];
  if (staticEntries.length > 0) {
    groups.push({
      key: "pages",
      label: trimmedQuery ? "Pages" : "Quick links",
      items: staticEntries.map(toPaletteItem),
    });
  }
  if (entityResults) {
    for (const spec of ENTITY_GROUPS) {
      const items = entityResults[spec.key];
      if (items.length === 0) continue;
      groups.push({
        key: spec.key,
        label: spec.label,
        items: items.map((item: WorkspaceSearchItem) => ({
          id: item.id,
          title: item.title,
          subtitle: item.subtitle,
          href: item.href,
          icon: spec.icon,
        })),
      });
    }
  }

  let runningIndex = 0;
  const renderedGroups = groups.map((group) => {
    const start = runningIndex;
    runningIndex += group.items.length;
    return { ...group, start };
  });
  const totalResults = runningIndex;
  const flatResults = flattenResultGroups(groups.map((group) => ({ items: group.items })));
  const safeIndex = clampSelection(activeIndex, totalResults);
  const entityLoading = entityStatus === "loading";
  const showError = entityStatus === "error";
  const showNoResults = totalResults === 0 && !entityLoading && !showError;

  // ── Close (restores focus to the trigger) ───────────────────────────────
  const close = useCallback(() => {
    setOpen(false);
    setQuery("");
    setRetryNonce(0);
    setActiveIndex(0);
    if (typeof window !== "undefined") {
      window.requestAnimationFrame(() => triggerRef.current?.focus());
    }
  }, []);

  // ── Global Ctrl/Cmd+K shortcut ──────────────────────────────────────────
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if ((event.metaKey || event.ctrlKey) && !event.altKey && event.key.toLowerCase() === "k") {
        event.preventDefault();
        setOpen(true);
        if (typeof window !== "undefined") {
          window.requestAnimationFrame(() => inputRef.current?.focus());
        }
      }
    };
    window.addEventListener("keydown", onKeyDown, true);
    return () => window.removeEventListener("keydown", onKeyDown, true);
  }, []);

  // Focus + select the input each time the dialog opens.
  useEffect(() => {
    if (!open) return;
    inputRef.current?.focus();
    inputRef.current?.select();
  }, [open]);

  // Lock background scroll while the modal is open.
  useEffect(() => {
    if (!open) return;
    const previous = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.body.style.overflow = previous;
    };
  }, [open]);

  // Escape closes; Tab is trapped inside the dialog (options are reached with
  // the arrow keys, so result links are not in the tab order).
  useEffect(() => {
    if (!open) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault();
        event.stopPropagation();
        close();
        return;
      }
      if (event.key !== "Tab") return;
      const dialog = dialogRef.current;
      if (!dialog) return;
      const focusable = Array.from(dialog.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR));
      if (focusable.length === 0) {
        event.preventDefault();
        return;
      }
      const first = focusable[0];
      const last = focusable[focusable.length - 1];
      if (!first || !last) return;
      const activeElement = document.activeElement;
      const inside = activeElement instanceof Node && dialog.contains(activeElement);
      if (!inside) {
        event.preventDefault();
        (event.shiftKey ? last : first).focus();
        return;
      }
      if (!event.shiftKey && activeElement === last) {
        event.preventDefault();
        first.focus();
      } else if (event.shiftKey && activeElement === first) {
        event.preventDefault();
        last.focus();
      }
    };
    document.addEventListener("keydown", onKeyDown, true);
    return () => document.removeEventListener("keydown", onKeyDown, true);
  }, [open, close]);

  // Any route change closes the palette (covers keyboard/mouse navigation even
  // if a link's onClick did not run).
  useEffect(() => {
    if (lastPathnameRef.current === pathname) return;
    lastPathnameRef.current = pathname;
    if (open) close();
  }, [pathname, open, close]);

  // ── Debounced workspace search (2+ characters) ──────────────────────────
  useEffect(() => {
    if (trimmedQuery.length < 2) {
      setEntityState({ query: trimmedQuery, status: "idle", results: null, error: null });
      return;
    }
    const controller = new AbortController();
    setEntityState({ query: trimmedQuery, status: "loading", results: null, error: null });

    const timer = window.setTimeout(async () => {
      try {
        const response = await fetch(`/api/search?q=${encodeURIComponent(trimmedQuery)}`, {
          method: "GET",
          credentials: "same-origin",
          headers: { Accept: "application/json" },
          cache: "no-store",
          signal: controller.signal,
        });
        if (response.status === 401) {
          throw new Error("Your session has expired. Sign in again to search workspace records.");
        }
        if (!response.ok) {
          throw new Error(`Workspace search is unavailable right now (HTTP ${response.status}).`);
        }
        let payload: unknown;
        try {
          payload = await response.json();
        } catch {
          throw new Error("Workspace search returned an unreadable response.");
        }
        const results = normalizeSearchResponse(payload);
        if (!results) throw new Error("Workspace search returned an unexpected response.");
        // Never apply a response for a query that is no longer current.
        if (controller.signal.aborted) return;
        setEntityState({ query: trimmedQuery, status: "ready", results, error: null });
      } catch (error) {
        if (controller.signal.aborted) return;
        if (error instanceof DOMException && error.name === "AbortError") return;
        setEntityState({
          query: trimmedQuery,
          status: "error",
          results: null,
          error:
            error instanceof Error && error.message
              ? error.message
              : "Workspace search failed. Please try again.",
        });
      }
    }, 200);

    return () => {
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [trimmedQuery, retryNonce]);

  // Keep the active index valid as the visible result set changes.
  useEffect(() => {
    setActiveIndex((current) => clampSelection(current, totalResults));
  }, [totalResults]);

  // Keep the active option visible when navigating by keyboard.
  useEffect(() => {
    if (!open || safeIndex < 0) return;
    const node = itemRefs.current[safeIndex];
    if (node && typeof node.scrollIntoView === "function") {
      node.scrollIntoView({ block: "nearest" });
    }
  }, [open, safeIndex, totalResults]);

  // A new query starts at the top of the result list.
  useEffect(() => {
    if (listRef.current) listRef.current.scrollTop = 0;
  }, [trimmedQuery, open]);

  // ── Handlers ────────────────────────────────────────────────────────────
  const handleQueryChange = (value: string) => {
    setQuery(value);
    setActiveIndex(0);
  };

  const handleInputKeyDown = (event: ReactKeyboardEvent<HTMLInputElement>) => {
    if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      if (totalResults === 0) return;
      event.preventDefault();
      const delta = event.key === "ArrowDown" ? 1 : -1;
      setActiveIndex((current) => moveSelection(clampSelection(current, totalResults), delta, totalResults));
      return;
    }
    if (event.key === "Home" && totalResults > 0) {
      event.preventDefault();
      setActiveIndex(0);
      return;
    }
    if (event.key === "End" && totalResults > 0) {
      event.preventDefault();
      setActiveIndex(totalResults - 1);
      return;
    }
    if (event.key === "Enter") {
      if (event.nativeEvent.isComposing) return;
      const activeItem = safeIndex >= 0 ? flatResults[safeIndex] : undefined;
      if (!activeItem) return;
      event.preventDefault();
      itemRefs.current[safeIndex]?.click();
    }
  };

  const palette = open
    ? createPortal(
        <div
          className="fixed inset-0 z-[70] flex items-start justify-center overflow-y-auto bg-black/50 p-4 pt-[9vh] backdrop-blur-sm sm:pt-[12vh]"
          data-command-palette-overlay="true"
          onMouseDown={(event) => {
            if (event.target === event.currentTarget) close();
          }}
        >
          <div
            ref={dialogRef}
            role="dialog"
            aria-modal="true"
            aria-labelledby="command-palette-title"
            data-command-palette="dialog"
            className="relative w-full max-w-xl overflow-hidden rounded-xl border bg-card text-card-foreground shadow-2xl"
          >
            <h2 id="command-palette-title" className="sr-only">
              Search or jump to…
            </h2>

            <div className="flex items-center gap-2 border-b px-3">
              <Search className="ml-1 h-4 w-4 shrink-0 text-muted-foreground" aria-hidden="true" />
              <label htmlFor="command-palette-input" className="sr-only">
                Search pages and workspace records
              </label>
              <Input
                ref={inputRef}
                id="command-palette-input"
                type="text"
                value={query}
                onChange={(event) => handleQueryChange(event.target.value)}
                onKeyDown={handleInputKeyDown}
                role="combobox"
                aria-expanded={open}
                aria-controls={totalResults > 0 ? "command-palette-results" : undefined}
                aria-autocomplete="list"
                aria-activedescendant={safeIndex >= 0 ? optionId(safeIndex) : undefined}
                placeholder="Search pages, companies, contacts, opportunities, threads…"
                maxLength={100}
                autoComplete="off"
                autoCorrect="off"
                autoCapitalize="none"
                spellCheck={false}
                enterKeyHint="go"
                className="h-12 flex-1 border-0 bg-transparent px-1 text-[15px] shadow-none focus-visible:ring-0"
              />
              <kbd className="hidden items-center rounded border bg-secondary px-1.5 py-0.5 font-mono text-[10px] text-muted-foreground sm:inline-flex">
                Esc
              </kbd>
              <Button
                type="button"
                variant="ghost"
                size="icon"
                aria-label="Close search"
                title="Close search"
                onClick={close}
                className="h-8 w-8 shrink-0 text-muted-foreground"
              >
                <X className="h-4 w-4" />
              </Button>
            </div>

            <div
              ref={listRef}
              className="max-h-[min(60vh,430px)] overflow-y-auto scrollbar-thin p-2"
              data-command-palette-scroll="true"
            >
              {totalResults > 0 && (
                <div
                  id="command-palette-results"
                  role="listbox"
                  aria-label="Search results"
                  className="space-y-1"
                >
                  {renderedGroups.map((group) => (
                    <div
                      key={group.key}
                      role="group"
                      aria-labelledby={`command-palette-group-${group.key}`}
                      data-search-group={group.key}
                    >
                      <div
                        id={`command-palette-group-${group.key}`}
                        className="px-2.5 pb-1 pt-2 text-[10.5px] font-semibold uppercase tracking-wide text-muted-foreground/70"
                      >
                        {group.label}
                      </div>
                      <div className="space-y-0.5">
                        {group.items.map((item, itemIndex) => {
                          const index = group.start + itemIndex;
                          const active = index === safeIndex;
                          const Icon = item.icon;
                          return (
                            <Link
                              key={`${group.key}:${item.id}`}
                              href={item.href}
                              id={optionId(index)}
                              ref={(node) => {
                                itemRefs.current[index] = node;
                              }}
                              role="option"
                              aria-selected={active}
                              tabIndex={-1}
                              data-search-result={index}
                              data-search-kind={group.key}
                              onMouseEnter={() => setActiveIndex(index)}
                              onClick={() => close()}
                              className={cn(
                                "flex items-center gap-2.5 rounded-md px-2.5 py-2 text-sm outline-none transition-colors",
                                active
                                  ? "bg-accent text-foreground"
                                  : "text-muted-foreground hover:bg-accent/50 hover:text-foreground",
                              )}
                            >
                              <span
                                className={cn(
                                  "flex h-7 w-7 shrink-0 items-center justify-center rounded-md border bg-secondary/60",
                                  active && "border-primary/40 text-primary",
                                )}
                              >
                                <Icon className="h-3.5 w-3.5" aria-hidden="true" />
                              </span>
                              <span className="min-w-0 flex-1">
                                <span className="block truncate text-[13.5px] font-medium text-foreground">
                                  {item.title}
                                </span>
                                {item.subtitle && (
                                  <span className="mt-0.5 block truncate text-[11.5px] text-muted-foreground">
                                    {item.subtitle}
                                  </span>
                                )}
                              </span>
                              {active && (
                                <CornerDownLeft
                                  className="h-3.5 w-3.5 shrink-0 text-muted-foreground"
                                  aria-hidden="true"
                                />
                              )}
                            </Link>
                          );
                        })}
                      </div>
                    </div>
                  ))}
                </div>
              )}

              {entityLoading && (
                <div
                  role="status"
                  data-search-status="loading"
                  className="flex items-center gap-2 px-3 py-3 text-xs text-muted-foreground"
                >
                  <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                  Searching workspace records…
                </div>
              )}

              {showError && (
                <div
                  role="alert"
                  data-search-status="error"
                  className="mx-1 my-2 flex flex-wrap items-start justify-between gap-2 rounded-lg border border-destructive/40 bg-destructive/10 px-3 py-2.5 text-xs text-destructive"
                >
                  <span className="flex min-w-0 items-start gap-2">
                    <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                    <span className="min-w-0 break-words">
                      {entityError ?? "Workspace search failed. Please try again."}
                    </span>
                  </span>
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={() => setRetryNonce((nonce) => nonce + 1)}
                    className="h-7 shrink-0 border-destructive/40 px-2.5 text-[11px] text-destructive hover:bg-destructive/10 hover:text-destructive"
                  >
                    Try again
                  </Button>
                </div>
              )}

              {showNoResults && (
                <div
                  role="status"
                  data-search-status="empty"
                  className="flex flex-col items-center justify-center px-4 py-10 text-center"
                >
                  <Search className="mb-2 h-6 w-6 text-muted-foreground/40" aria-hidden="true" />
                  <p className="text-sm font-medium text-muted-foreground">
                    {`No results for “${trimmedQuery}”`}
                  </p>
                  <p className="mt-1 max-w-sm text-xs text-muted-foreground/70">
                    {trimmedQuery.length < 2
                      ? "Type at least 2 characters to search workspace records."
                      : "Try a different page, company, contact, opportunity or thread name."}
                  </p>
                </div>
              )}
            </div>

            <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 border-t px-4 py-2 text-[11px] text-muted-foreground">
              <span className="flex items-center gap-1.5">
                <kbd className="rounded border bg-secondary px-1 py-0.5 font-mono text-[10px]">↑</kbd>
                <kbd className="rounded border bg-secondary px-1 py-0.5 font-mono text-[10px]">↓</kbd>
                to navigate
                <kbd className="ml-1 rounded border bg-secondary px-1 py-0.5 font-mono text-[10px]">Enter</kbd>
                to open
                <kbd className="ml-1 rounded border bg-secondary px-1 py-0.5 font-mono text-[10px]">Esc</kbd>
                to close
              </span>
              <span className="text-muted-foreground/70">
                {trimmedQuery.length < 2
                  ? "Type 2+ characters to search workspace records"
                  : "Pages update instantly · records after 2+ characters"}
              </span>
            </div>
          </div>
        </div>,
        document.body,
      )
    : null;

  return (
    <>
      <button
        ref={triggerRef}
        type="button"
        onClick={() => setOpen(true)}
        aria-label="Search or jump to…"
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-keyshortcuts="Control+K Meta+K"
        title="Search or jump to… (Ctrl K / ⌘K)"
        data-search-trigger="true"
        className="inline-flex h-8 w-8 items-center justify-center gap-2 rounded-md border border-input bg-card px-0 text-[12.5px] text-muted-foreground shadow-sm transition-colors hover:bg-accent hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring sm:w-auto sm:justify-start sm:px-2"
      >
        <Search className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
        <span className="hidden sm:inline">Search or jump to…</span>
        <span className="hidden items-center gap-1 md:inline-flex">
          <kbd className="rounded border bg-secondary px-1 py-0.5 font-mono text-[10px] leading-none">⌘K</kbd>
          <span className="text-[10px] text-muted-foreground/50">/</span>
          <kbd className="rounded border bg-secondary px-1 py-0.5 font-mono text-[10px] leading-none">Ctrl K</kbd>
        </span>
      </button>
      {palette}
    </>
  );
}
