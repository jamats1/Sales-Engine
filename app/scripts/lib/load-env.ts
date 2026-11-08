import { readFileSync, existsSync } from "node:fs";

/**
 * Minimal .env loader for standalone scripts (worker, seeds, imports) so
 * they share the app's configuration without adding a dependency.
 * Does not override variables already set in the shell.
 */
export function loadEnvFiles(paths = [".env.local", ".env"]): void {
  for (const p of paths) {
    if (!existsSync(p)) continue;
    const text = readFileSync(p, "utf8");
    for (const line of text.split(/\r?\n/)) {
      const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/);
      if (!m) continue;
      const [, key, raw] = m;
      if (!key || raw === undefined || process.env[key] !== undefined) continue;
      process.env[key] = raw.replace(/^["']|["']$/g, "");
    }
  }
}
