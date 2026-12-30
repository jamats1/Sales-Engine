/** SQLite FK integrity: dev database + fresh fully-migrated database. */
import { createRequire } from "node:module";
import { SqliteRepository } from "../src/server/db/sqlite";

const { DatabaseSync: Database } = createRequire(import.meta.url)("node:sqlite") as typeof import("node:sqlite");

const dev = new Database(".data/sales-engine.db");
const fkDev = dev.prepare("PRAGMA foreign_keys").get() as Record<string, number>;
const vDev = dev.prepare("PRAGMA foreign_key_check").all();
console.log("dev DB: foreign_keys =", JSON.stringify(fkDev), "| violations =", vDev.length);
dev.close();

const repo = new SqliteRepository(":memory:");
const fresh = (repo as unknown as { db: InstanceType<typeof Database> }).db;
const fkFresh = fresh.prepare("PRAGMA foreign_keys").get() as Record<string, number>;
const vFresh = fresh.prepare("PRAGMA foreign_key_check").all();
console.log("fresh migrated DB: foreign_keys =", JSON.stringify(fkFresh), "| violations =", vFresh.length);
repo.close();

if (vDev.length || vFresh.length) { console.log("SQLITE FK INTEGRITY: FAIL"); process.exit(1); }
console.log("SQLITE FK INTEGRITY: PASS");
