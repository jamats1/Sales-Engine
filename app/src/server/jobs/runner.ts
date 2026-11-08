import { getEnv } from "@/env";
import { getRepository } from "@/server/db";
import { runDiscoveryJob } from "./pipeline";

/**
 * Durable job runner (PRD §6): lease-based claiming, retry with backoff,
 * audit trail, graceful failure. The same code path is used by the CLI
 * worker (`npm run worker`) and by the in-app "Run now" action.
 */

const LEASE_SECONDS = 300;
const BASE_BACKOFF_SECONDS = 30;

export async function processOneJob(workerId: string): Promise<string | null> {
  const repo = getRepository();
  const env = getEnv();
  const job = await repo.claimNextJob(workerId, LEASE_SECONDS);
  if (!job) return null;
  try {
    await runDiscoveryJob(job.id);
    return job.id;
  } catch (err) {
    const message = err instanceof Error ? err.message.slice(0, 500) : "unknown error";
    const fresh = await repo.getJob(job.id);
    const attempts = fresh?.attempts ?? job.attempts;
    if (attempts < (fresh?.maxAttempts ?? env.JOB_MAX_ATTEMPTS)) {
      const delay = BASE_BACKOFF_SECONDS * Math.pow(2, Math.max(0, attempts - 1));
      await repo.rescheduleJob(job.id, new Date(Date.now() + delay * 1000).toISOString(), message);
      await repo.insertAuditEvent({
        actorId: null, brandId: job.brandId, entity: "discovery_job", entityId: job.id,
        action: "retry_scheduled", metadata: { attempts, delaySeconds: delay, error: message },
      });
    } else {
      await repo.failJob(job.id, message);
      await repo.insertAuditEvent({
        actorId: null, brandId: job.brandId, entity: "discovery_job", entityId: job.id,
        action: "failed", metadata: { attempts, error: message },
      });
    }
    return job.id;
  } finally {
    await repo.releaseJobClaim(job.id, workerId);
  }
}

/** Continuous worker loop with graceful shutdown. */
export async function runWorkerLoop(workerId: string, pollMs = 3000): Promise<void> {
  let stop = false;
  const onSig = () => { stop = true; };
  process.on("SIGINT", onSig);
  process.on("SIGTERM", onSig);
  console.log(`[worker ${workerId}] started; polling every ${pollMs}ms`);
  while (!stop) {
    try {
      const id = await processOneJob(workerId);
      if (!id) await new Promise((r) => setTimeout(r, pollMs));
      else console.log(`[worker ${workerId}] processed job ${id}`);
    } catch (err) {
      console.error(`[worker ${workerId}] loop error:`, err);
      await new Promise((r) => setTimeout(r, pollMs * 2));
    }
  }
  console.log(`[worker ${workerId}] stopped`);
}
