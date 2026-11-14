"use client";

import { useActionState, useEffect, useState, useTransition } from "react";
import { createCatalogLinkAction, deleteCatalogLinkAction } from "@/server/catalog-actions";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";

type Link = { id: string; label: string; url: string; industryTag: string | null; isDefault: boolean };

/** Local state updated directly from each action's result - see
 *  users-client.tsx's TeamAccessPanel for why (confirmed via real browser
 *  testing that revalidatePath alone doesn't reliably re-render an
 *  already-mounted client list in time). */
export function CatalogLinksPanel({ initialLinks, isAdmin }: { initialLinks: Link[]; isAdmin: boolean }) {
  const [links, setLinks] = useState(initialLinks);
  const [pending, startTransition] = useTransition();
  const [rowError, setRowError] = useState<{ id: string; message: string } | null>(null);
  const [addState, addFormAction, addPending] = useActionState(createCatalogLinkAction, { error: null as string | null });

  useEffect(() => {
    if (addState.link) setLinks((prev) => [...prev, addState.link!]);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [addState.link]);

  return (
    <div className="space-y-5">
      {links.length === 0 ? (
        <p className="text-sm text-muted-foreground">No catalog links yet.</p>
      ) : (
        <ul className="divide-y">
          {links.map((l) => (
            <li key={l.id} className="flex items-center justify-between gap-3 py-2.5">
              <div className="min-w-0">
                <div className="flex items-center gap-2">
                  <span className="font-medium">{l.label}</span>
                  {l.industryTag && <Badge variant="muted">{l.industryTag}</Badge>}
                  {l.isDefault && <Badge variant="success">default</Badge>}
                </div>
                <div className="truncate text-xs text-muted-foreground">{l.url}</div>
              </div>
              {isAdmin && (
                <div className="shrink-0 text-right">
                  <Button
                    variant="ghost" size="sm" className="text-destructive" disabled={pending}
                    onClick={() => {
                      if (!confirm(`Remove "${l.label}"? Any campaign message using {{catalog_url}} will just stop matching it.`)) return;
                      setRowError(null);
                      startTransition(async () => {
                        const r = await deleteCatalogLinkAction(l.id);
                        if (r.error) { setRowError({ id: l.id, message: r.error }); return; }
                        setLinks((prev) => prev.filter((x) => x.id !== l.id));
                      });
                    }}
                  >Remove</Button>
                  {rowError?.id === l.id && <div className="mt-1 text-xs text-destructive">{rowError.message}</div>}
                </div>
              )}
            </li>
          ))}
        </ul>
      )}

      {isAdmin && (
        <form action={addFormAction} className="grid gap-3 border-t pt-4 lg:grid-cols-2">
          <p className="text-sm font-medium lg:col-span-2">Add a catalog link</p>
          <div className="space-y-1">
            <label className="text-xs font-medium">Label *</label>
            <Input name="label" required placeholder="e.g. Home Organization Catalog" />
          </div>
          <div className="space-y-1">
            <label className="text-xs font-medium">URL *</label>
            <Input name="url" type="url" required placeholder="https://example.com/catalog.pdf" />
          </div>
          <div className="space-y-1">
            <label className="text-xs font-medium">Industry tag</label>
            <Input name="industryTag" placeholder="e.g. home organization (leave blank for the default)" />
          </div>
          <label className="flex items-center gap-2 self-end pb-2 text-sm">
            <input type="checkbox" name="isDefault" className="h-4 w-4 rounded border-input" />
            Use as the default when nothing else matches
          </label>
          <div className="flex items-center gap-3 lg:col-span-2">
            <Button type="submit" disabled={addPending}>{addPending ? "Adding…" : "Add catalog link"}</Button>
            {addState.error && <p className="text-sm text-destructive">{addState.error}</p>}
          </div>
        </form>
      )}
    </div>
  );
}
