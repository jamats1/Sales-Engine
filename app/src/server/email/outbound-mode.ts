import { getEnv } from "@/env";

/**
 * Interactive outbound-email gate for the web application.
 *
 * The standalone email worker is a separate process and is intentionally not
 * gated by this flag. The web app uses it to stay read-only while the worker
 * host is unavailable (for example, a Vercel-only recovery deployment).
 */
export function isOutboundSendingEnabled(): boolean {
  return getEnv().OUTBOUND_SENDING_ENABLED;
}

export const OUTBOUND_PAUSED_MESSAGE =
  "Outbound email is paused while this deployment is in Vercel-only recovery mode. Viewing mail and local edits still work, but replies, forwards, and campaign launches are disabled until a worker host is restored.";
