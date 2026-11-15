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
      {/* overflow-hidden is the backstop, not the fix: a flex item's own
       * automatic minimum width is its content's min-content size, so
       * without it, sufficiently wide content inside `list` (e.g. a long
       * campaign name) could still force this item past 340px even with
       * shrink-0 set. The real fix is giving that content its own
       * full-width row (see conversation-list.tsx) so it never needs to be
       * this wide in the first place - this just guarantees nothing here
       * ever visibly spills into the message panel beside it, however it
       * happens. */}
      <div className={`w-full min-w-0 shrink-0 overflow-hidden md:w-[340px] ${hasSelection ? "hidden md:block" : "block"}`}>
        {list}
      </div>
      <div className={`min-w-0 flex-1 overflow-hidden ${hasSelection ? "block" : "hidden md:block"}`}>
        {children}
      </div>
    </>
  );
}
