import type { LucideIcon } from "lucide-react";
import type { ReactNode } from "react";

const TINTS: Record<string, string> = {
  sky: "bg-sky-500/15 text-sky-400",
  emerald: "bg-emerald-500/15 text-emerald-400",
  amber: "bg-amber-500/15 text-amber-400",
  violet: "bg-violet-500/15 text-violet-400",
  rose: "bg-rose-500/15 text-rose-400",
  cyan: "bg-cyan-500/15 text-cyan-400",
};

export function PageHeader({
  title, description, icon: Icon, tint = "sky", actions,
}: {
  title: string;
  description?: string;
  icon: LucideIcon;
  tint?: keyof typeof TINTS;
  actions?: ReactNode;
}) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-3">
      <div className="flex items-center gap-3">
        <span className={`flex h-9 w-9 items-center justify-center rounded-lg ${TINTS[tint]}`}>
          <Icon className="h-5 w-5" />
        </span>
        <div>
          <h1 className="text-xl font-semibold tracking-tight">{title}</h1>
          {description && <p className="text-sm text-muted-foreground">{description}</p>}
        </div>
      </div>
      {actions}
    </div>
  );
}
