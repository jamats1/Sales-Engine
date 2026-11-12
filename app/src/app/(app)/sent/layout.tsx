import { ResponsiveInboxShell } from "../inbox/responsive-shell";

// Same parallel-route + responsive pattern as inbox/layout.tsx, kept as a
// separate slot so Sent's list (only outbound-latest threads) never swaps
// with Inbox's.
export default function SentLayout({ children, list }: { children: React.ReactNode; list: React.ReactNode }) {
  return (
    <div className="flex h-[calc(100vh-7rem)] overflow-hidden rounded-lg border bg-card">
      <ResponsiveInboxShell basePath="/sent" list={list}>{children}</ResponsiveInboxShell>
    </div>
  );
}
