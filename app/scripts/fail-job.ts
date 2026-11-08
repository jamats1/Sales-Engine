/** Mark a stuck (locked) job as failed. Usage: npx tsx scripts/fail-job.ts <jobId> */
import { loadEnvFiles } from "./lib/load-env";

async function main() {
  loadEnvFiles();
  const [jobId] = process.argv.slice(2);
  if (!jobId) {
    console.error("Usage: npx tsx scripts/fail-job.ts <jobId>");
    process.exit(1);
  }
  const { getRepository } = await import("../src/server/db");
  const repo = getRepository();
  await repo.failJob(jobId, "abandoned by operator (script run was interrupted)");
  const job = await repo.getJob(jobId);
  console.log(`Job ${jobId} → ${job?.status}`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
