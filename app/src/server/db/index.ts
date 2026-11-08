import { getEnv } from "@/env";
import { SqliteRepository } from "./sqlite";
import { SupabaseRepository } from "./supabase";
import type { Repository } from "./types";

/**
 * Repository factory with a process-wide singleton.
 * Driver selection: explicit DATABASE_DRIVER, else Supabase when its env is
 * present, else local SQLite (dev fallback — see README "Local dev database").
 */
let repo: Repository | null = null;

export function getRepository(): Repository {
  if (repo) return repo;
  const env = getEnv();
  if (env.driver === "supabase") {
    repo = new SupabaseRepository(env.NEXT_PUBLIC_SUPABASE_URL!, env.SUPABASE_SERVICE_ROLE_KEY!);
  } else {
    repo = new SqliteRepository(env.SQLITE_PATH);
  }
  return repo;
}

/** Test hook: inject a repository instance (e.g. in-memory SQLite). */
export function setRepositoryForTesting(r: Repository | null): void {
  repo = r;
}
