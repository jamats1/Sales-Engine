"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import type { ReactNode } from "react";

/**
 * The conversation list lives in the @list parallel-route slot so it
 * survives navigation between a thread and the list unchanged (see
 * inbox/layout.tsx) — which means it is NOT re-rendered by the server when
 * the selected thread changes, so it can't know the active id from props.
 * usePathname() is a client hook that reacts to every navigation
 * regardless of server-side RSC caching, so the active highlight stays
 * correct without needing the list itself to re-render.
 */
export function ActiveRowLink({ href, className, activeClassName, inactiveClassName, children }: {
  href: string; className: string; activeClassName: string; inactiveClassName: string; children: ReactNode;
}) {
  const pathname = usePathname();
  const active = pathname === href;
  return (
    <Link href={href} className={`${className} ${active ? activeClassName : inactiveClassName}`}>
      {children}
    </Link>
  );
}
