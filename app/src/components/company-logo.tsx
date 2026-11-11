"use client";

import { useState } from "react";
import { cn } from "@/lib/utils";
import { initialsOf } from "./avatar";

const HUES = [
  "bg-sky-500/15 text-sky-400",
  "bg-violet-500/15 text-violet-400",
  "bg-emerald-500/15 text-emerald-400",
  "bg-amber-500/15 text-amber-400",
  "bg-rose-500/15 text-rose-400",
  "bg-cyan-500/15 text-cyan-400",
  "bg-indigo-500/15 text-indigo-400",
  "bg-orange-500/15 text-orange-400",
];

function hashStr(src: string): number {
  let h = 0;
  for (const ch of src.toLowerCase()) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  return h;
}

/**
 * Company logo component: tries Clearbit → Google favicon → initials fallback.
 * Uses a deterministic color from the same palette as Avatar for the fallback.
 */
export function CompanyLogo({
  name,
  domain,
  size = "md",
  className,
}: {
  name?: string | null;
  domain?: string | null;
  size?: "sm" | "md" | "lg";
  className?: string;
}) {
  const [status, setStatus] = useState<"loading" | "error">("loading");

  // No domain available → show initials immediately
  const cleanDomain = domain?.replace(/^https?:\/\//, "").replace(/\/.*$/, "") || null;
  const showFallback = !cleanDomain || status === "error";

  const src = name ?? cleanDomain ?? "?";
  const h = hashStr(src);
  const hue = HUES[h % HUES.length];

  const sz =
    size === "lg"
      ? "h-10 w-10 text-sm"
      : size === "sm"
        ? "h-7 w-7 text-[11px]"
        : "h-8 w-8 text-xs";

  if (showFallback) {
    return (
      <span
        aria-hidden="true"
        className={cn(
          "flex shrink-0 items-center justify-center rounded-full font-semibold",
          sz,
          hue,
          className,
        )}
        title={src}
      >
        {initialsOf(name, cleanDomain)}
      </span>
    );
  }

  // Try Clearbit first, then Google favicon
  const clearbitUrl = `https://logo.clearbit.com/${cleanDomain}?size=64`;
  const googleFaviconUrl = `https://www.google.com/s2/favicons?domain=${cleanDomain}&sz=64`;

  return (
    <span
      aria-hidden="true"
      className={cn(
        "flex shrink-0 items-center justify-center rounded-full overflow-hidden bg-secondary/50",
        sz,
        className,
      )}
      title={src}
    >
      <img
        src={clearbitUrl}
        alt=""
        className="h-full w-full object-cover"
        onError={(e) => {
          // Clearbit failed, try Google favicon
          const img = e.target as HTMLImageElement;
          if (img.src.includes("clearbit")) {
            img.src = googleFaviconUrl;
          } else {
            setStatus("error");
          }
        }}
      />
    </span>
  );
}
