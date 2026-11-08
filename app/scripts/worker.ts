/**
 * Durable discovery worker. Usage: npm run worker
 * Polls the job queue and executes discovery jobs with retries/backoff.
 */
import { loadEnvFiles } from "./lib/load-env";

async function main() {
  loadEnvFiles();
  const { runWorkerLoop } = await import("../src/server/jobs/runner");
  await runWorkerLoop(`worker-${process.pid}`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
