import Link from "next/link";
import { Building2, ExternalLink } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { countryName } from "@/lib/countries";
import { cn } from "@/lib/utils";
import type { CompanyDetail, ContactListItem } from "@/server/db/types";

/**
 * Buyer organisation summary + the buyer's contacts. The primary contact is
 * highlighted; contacts are read-only here (managed on the Contacts page).
 */
export function BuyerContacts({
  company,
  contacts,
  primaryContactId,
}: {
  company: CompanyDetail | null;
  contacts: ContactListItem[];
  primaryContactId: string | null;
}) {
  const ordered = [...contacts].sort((a, b) => {
    if (a.id === primaryContactId) return -1;
    if (b.id === primaryContactId) return 1;
    return a.fullName.localeCompare(b.fullName);
  });

  return (
    <Card>
      <CardHeader className="pb-3">
        <CardTitle className="flex items-center gap-2">
          <Building2 className="h-4 w-4 text-muted-foreground" />
          Buyer &amp; contacts
        </CardTitle>
        <CardDescription>The buying organisation and the people linked to this opportunity.</CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        {company ? (
          <div className="space-y-1.5">
            <Link
              href={`/companies/${company.id}`}
              className="inline-flex items-center gap-1.5 text-sm font-semibold text-primary hover:underline"
            >
              {company.displayName}
              <ExternalLink className="h-3.5 w-3.5" />
            </Link>
            <div className="flex flex-wrap gap-x-3 gap-y-1 text-xs text-muted-foreground">
              {company.countryCode && (
                <span>
                  {company.countryCode} · {countryName(company.countryCode)}
                </span>
              )}
              {company.industry && <span>{company.industry}</span>}
              {company.website && (
                <a
                  href={company.website}
                  target="_blank"
                  rel="noreferrer"
                  className="max-w-full break-all text-primary hover:underline"
                >
                  {company.normalizedDomain ?? company.website}
                </a>
              )}
            </div>
            {company.description && (
              <p className="line-clamp-3 text-xs leading-relaxed text-muted-foreground">{company.description}</p>
            )}
          </div>
        ) : (
          <p className="rounded-lg border border-dashed px-3 py-3 text-xs text-muted-foreground">
            Buyer company record not found in this workspace.
          </p>
        )}

        <div className="border-t pt-3">
          <div className="mb-2 flex items-center justify-between gap-2">
            <span className="text-[10.5px] font-semibold uppercase tracking-wide text-muted-foreground/70">
              {`Contacts (${contacts.length})`}
            </span>
            <Link href="/contacts" className="text-[11px] font-medium text-primary hover:underline">
              Manage contacts
            </Link>
          </div>
          {ordered.length === 0 ? (
            <p className="rounded-lg border border-dashed px-3 py-4 text-center text-xs text-muted-foreground">
              No contacts recorded for this buyer yet.
            </p>
          ) : (
            <ul className="scrollbar-thin max-h-80 space-y-2 overflow-y-auto pr-1">
              {ordered.map((contact) => {
                const isPrimary = contact.id === primaryContactId;
                const roleLine =
                  [contact.role, contact.publishedTitle, contact.authorityClass?.replaceAll("_", " ")]
                    .filter(Boolean)
                    .join(" · ") || "Role not recorded";
                return (
                  <li
                    key={contact.id}
                    className={cn(
                      "rounded-md border px-2.5 py-2 text-xs",
                      isPrimary ? "border-primary/40 bg-primary/5" : "bg-secondary/20",
                    )}
                  >
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="min-w-0 break-words text-[13px] font-medium">{contact.fullName}</span>
                      {isPrimary && (
                        <Badge variant="default" className="px-1.5 py-0 text-[9.5px]">
                          Primary
                        </Badge>
                      )}
                      {contact.emailStatus !== "unknown" && (
                        <Badge variant="outline" className="px-1.5 py-0 text-[9.5px]">
                          {contact.emailStatus.replaceAll("_", " ")}
                        </Badge>
                      )}
                    </div>
                    <div className="mt-0.5 break-words text-[11px] text-muted-foreground">{roleLine}</div>
                    <div className="mt-1 text-[11px]">
                      {contact.email ? (
                        <a href={`mailto:${contact.email}`} className="break-all text-primary hover:underline">
                          {contact.email}
                        </a>
                      ) : (
                        <span className="text-muted-foreground/60">No email recorded</span>
                      )}
                    </div>
                  </li>
                );
              })}
            </ul>
          )}
        </div>
      </CardContent>
    </Card>
  );
}
