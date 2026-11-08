/**
 * Dev seed: creates the two brands and dev users with memberships.
 * Usage: npm run seed:dev   (idempotent — safe to re-run)
 */
import bcrypt from "bcryptjs";
import { loadEnvFiles } from "./lib/load-env";

async function main() {
  loadEnvFiles();
  const { getEnv } = await import("../src/env");
  const { getRepository } = await import("../src/server/db");
  const { seedBrands } = await import("../src/server/seed/brands");

  const env = getEnv();
  if (env.driver !== "sqlite") {
    console.log("Driver is supabase — use supabase/seed.sql instead of this script.");
    return;
  }
  const repo = getRepository();
  const { soleyId, huandaId } = await seedBrands(repo);
  console.log(`Brands seeded: Soley B2B (${soleyId}), Huanda Shop (${huandaId})`);

  for (const [email, password, name] of [
    [env.DEV_ADMIN_EMAIL, env.DEV_ADMIN_PASSWORD, "Admin"],
    [env.DEV_RESEARCHER_EMAIL, env.DEV_RESEARCHER_PASSWORD, "Researcher"],
  ] as const) {
    let user = await repo.getUserByEmail(email);
    if (!user) {
      const hash = await bcrypt.hash(password, 10);
      const id = await repo.createUser(email, name, hash);
      user = { id, email, name, passwordHash: hash };
      console.log(`Created dev user ${email}`);
    } else {
      console.log(`Dev user ${email} already exists`);
    }
    await repo.addMembership(user.id, soleyId, email.includes("admin") ? "admin" : "researcher");
    await repo.addMembership(user.id, huandaId, email.includes("admin") ? "admin" : "researcher");
  }
  console.log("Memberships ensured for both brands.");
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
