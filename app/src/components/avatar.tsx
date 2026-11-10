import { cn } from "@/lib/utils";

/** Deterministic initials avatar — no images needed, recognizable per person. */
const HUES = ["bg-sky-500/15 text-sky-400", "bg-violet-500/15 text-violet-400", "bg-emerald-500/15 text-emerald-400", "bg-amber-500/15 text-amber-400", "bg-rose-500/15 text-rose-400", "bg-cyan-500/15 text-cyan-400", "bg-indigo-500/15 text-indigo-400", "bg-orange-500/15 text-orange-400"];

export function initialsOf(name: string | null | undefined, email?: string | null): string {
  const src = (name ?? email ?? "?").trim();
  const parts = src.split(/\s+/).filter(Boolean);
  if (parts.length >= 2) return (parts[0]![0]! + parts[1]![0]!).toUpperCase();
  return src.slice(0, 2).toUpperCase();
}

export function Avatar({ name, email, size = "md", className }: { name?: string | null; email?: string | null; size?: "sm" | "md" | "lg"; className?: string }) {
  const src = name ?? email ?? "?";
  let h = 0;
  for (const ch of src.toLowerCase()) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  const cls = HUES[h % HUES.length];
  const sz = size === "lg" ? "h-10 w-10 text-sm" : size === "sm" ? "h-7 w-7 text-[11px]" : "h-8 w-8 text-xs";
  return (
    <span
      aria-hidden="true"
      className={cn("flex shrink-0 items-center justify-center rounded-full font-semibold", sz, cls)}
      title={src}
    >
      {initialsOf(name, email)}
    </span>
  );
}
