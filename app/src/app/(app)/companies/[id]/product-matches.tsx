import { Badge } from "@/components/ui/badge";
import type { CompanyProductMatchItem } from "@/server/db/types";

const LABELS: Record<CompanyProductMatchItem["classification"], string> = {
  strong_fit: "Strong fit",
  possible_fit: "Possible fit — needs investigation",
  no_fit: "No established fit",
};

const VARIANTS: Record<CompanyProductMatchItem["classification"], "success" | "warning" | "secondary"> = {
  strong_fit: "success",
  possible_fit: "warning",
  no_fit: "secondary",
};

export function ProductMatches({ matches }: { matches: CompanyProductMatchItem[] }) {
  if (matches.length === 0) {
    return (
      <p className="text-sm text-muted-foreground">
        Not yet evaluated against the Soley product catalogs — this runs automatically once a company is
        qualified (fit score 60+).
      </p>
    );
  }

  const strong = matches.filter((m) => m.classification === "strong_fit");
  const possible = matches.filter((m) => m.classification === "possible_fit");
  const noFit = matches.filter((m) => m.classification === "no_fit");

  const row = (m: CompanyProductMatchItem) => (
    <div key={m.id} className="border-b py-2 last:border-0">
      <div className="flex items-center justify-between gap-2">
        <div>
          <span className="font-medium">{m.productCategory}</span>
          <span className="ml-2 text-xs text-muted-foreground">({m.productCatalogName} catalog)</span>
        </div>
        <div className="flex items-center gap-2">
          <span className="text-xs text-muted-foreground">{m.matchScore}/100</span>
          <Badge variant={VARIANTS[m.classification]}>{LABELS[m.classification]}</Badge>
        </div>
      </div>
      <p className="mt-1 text-xs text-muted-foreground">{m.reasoning}</p>
      {m.recommendedApproach && <p className="mt-1 text-xs">→ {m.recommendedApproach}</p>}
      {m.productSourceUrl && (
        <a href={m.productSourceUrl} target="_blank" rel="noreferrer" className="mt-1 inline-block text-xs text-primary hover:underline">
          View catalog ↗
        </a>
      )}
    </div>
  );

  return (
    <div className="space-y-4 text-sm">
      {strong.length > 0 && (
        <div>
          <div className="mb-1 text-xs font-medium uppercase text-muted-foreground">Strong fit ({strong.length})</div>
          {strong.map(row)}
        </div>
      )}
      {possible.length > 0 && (
        <div>
          <div className="mb-1 text-xs font-medium uppercase text-muted-foreground">Possible fit ({possible.length})</div>
          {possible.map(row)}
        </div>
      )}
      {noFit.length > 0 && (
        <details>
          <summary className="cursor-pointer text-xs font-medium uppercase text-muted-foreground">
            No established fit ({noFit.length}) — click to show
          </summary>
          <div className="mt-2">{noFit.map(row)}</div>
        </details>
      )}
    </div>
  );
}
