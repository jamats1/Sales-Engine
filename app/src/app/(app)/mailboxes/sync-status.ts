import type { EmailMailbox } from "@/server/email/types";

// Mirrors scripts/email-worker.ts SYNC_INTERVAL_MS — the worker's own
// inbox-sync cadence. A successful IMAP login is not proof sync is keeping
// up (that was exactly how an ~11h stuck sync went unnoticed), so this is
// computed from real signals (last sync age, backlog) rather than read
// straight off the stored "health" field.
const SYNC_INTERVAL_MS = 300_000;

export type SyncState = { label: "Healthy" | "Delayed" | "Degraded" | "Disconnected"; variant: "success" | "warning" | "destructive" };

export function computeSyncState(mailbox: EmailMailbox): SyncState {
  if (mailbox.authStatus === "error" || mailbox.authStatus === "expired") return { label: "Disconnected", variant: "destructive" };
  if (mailbox.health === "degraded" || mailbox.syncBacklog > 50) return { label: "Degraded", variant: "warning" };
  if (!mailbox.lastSyncAt) return { label: "Delayed", variant: "warning" };
  const ageMs = Date.now() - new Date(mailbox.lastSyncAt).getTime();
  if (ageMs > SYNC_INTERVAL_MS * 3) return { label: "Delayed", variant: "warning" };
  return { label: "Healthy", variant: "success" };
}

export function formatRelative(iso: string | null): string {
  if (!iso) return "never";
  const ms = Date.now() - new Date(iso).getTime();
  if (ms < 60_000) return "just now";
  if (ms < 3_600_000) return `${Math.floor(ms / 60_000)}m ago`;
  if (ms < 86_400_000) return `${Math.floor(ms / 3_600_000)}h ago`;
  return `${Math.floor(ms / 86_400_000)}d ago`;
}
