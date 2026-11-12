import { ResponsiveInboxShell } from "./responsive-shell";

/**
 * The @list parallel-route slot is rendered here, shared by /inbox
 * (page.tsx) and /inbox/[id] (page.tsx). Per Next.js's documented
 * parallel-route behavior, a soft (client-side Link) navigation between two
 * routes that resolve to the SAME component for a given slot does not
 * re-render that slot — so clicking between conversations re-renders only
 * `children` (the detail pane); the list in `list` is untouched, not
 * re-fetched, scroll position preserved. @list has no [id] sub-route (see
 * @list/page.tsx) specifically so its match never changes when `id` does.
 */
export default function InboxLayout({ children, list }: { children: React.ReactNode; list: React.ReactNode }) {
  return (
    <div className="flex h-[calc(100vh-7rem)] overflow-hidden rounded-lg border bg-card">
      <ResponsiveInboxShell basePath="/inbox" list={list}>{children}</ResponsiveInboxShell>
    </div>
  );
}
