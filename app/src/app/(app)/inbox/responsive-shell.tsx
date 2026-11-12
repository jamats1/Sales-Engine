"use client";

import { usePathname } from "next/navigation";
import type { ReactNode } from "react";

/**
 * Found during the production acceptance audit: the 3-pane layout had no
 * responsive handling at all — a fixed 340px list pane plus a flex-1
 * detail pane on a narrow viewport either overflows or squeezes the
 * conversation unreadably, and the original brief explicitly asked for
 * "responsive navigation between list and detail" below the desktop
 * breakpoint instead of forcing both panes into a narrow screen.
 *
 * `list` and `children` are server-rendered content passed in as props —
 * this component only decides which one is visible at narrow widths,
 * using the same reactive usePathname() technique as ActiveRowLink, so no
 * extra server round-trip is needed to react to navigation.
 */
export function ResponsiveInboxShell({
  basePath, list, children,
}: { basePath: "/inbox" | "/sent"; list: ReactNode; children: ReactNode }) {
  const pathname = usePathname();
  const hasSelection = pathname !== basePath;

  return (
    <>
      <div className={`w-full shrink-0 md:w-[340px] ${hasSelection ? "hidden md:block" : "block"}`}>
        {list}
      </div>
      <div className={`min-w-0 flex-1 ${hasSelection ? "block" : "hidden md:block"}`}>
        {children}
      </div>
    </>
  );
}
