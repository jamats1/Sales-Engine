import { z } from "zod";

/**
 * Central environment validation. The app fails fast on boot if the
 * selected data driver is missing required configuration.
 */
const envSchema = z.object({
  DATABASE_DRIVER: z.enum(["sqlite", "supabase"]).optional(),
  SQLITE_PATH: z.string().default(".data/sales-engine.db"),

  // Private access allowlist (server-only). Comma/space separated emails.
  // Unset/empty = open mode (local dev). See src/server/auth/allowlist.ts.
  AUTHORIZED_EMAILS: z.string().optional(),

  NEXT_PUBLIC_SUPABASE_URL: z.string().url().optional().or(z.literal("")),
  NEXT_PUBLIC_SUPABASE_ANON_KEY: z.string().optional(),
  SUPABASE_SERVICE_ROLE_KEY: z.string().optional(),

  SESSION_SECRET: z.string().min(16).default("dev-only-change-me-0123456789abcdef"),
  DEV_ADMIN_EMAIL: z.string().email().default("admin@salesengine.local"),
  DEV_ADMIN_PASSWORD: z.string().min(8).default("change-me-admin"),
  DEV_RESEARCHER_EMAIL: z.string().email().default("researcher@salesengine.local"),
  DEV_RESEARCHER_PASSWORD: z.string().min(8).default("change-me-researcher"),

  // Emergency/outage switch for interactive outbound email: manual replies,
  // forwards, "send now", and campaign launch through the web app. The
  // standalone email worker is a separate process and is not gated here.
  // Default on for local development; set to "false" in Vercel-only recovery
  // mode while no worker host exists.
  OUTBOUND_SENDING_ENABLED: z
    .string()
    .optional()
    .transform((v) => v === undefined || v === "" || v === "1" || v === "true"),

  GOOGLE_CSE_API_KEY: z.string().optional(),
  GOOGLE_CSE_CX: z.string().optional(),

  // Full-web company discovery (replaces Google CSE, which is closed to new
  // customers as of 2026-01-20). Free tier: 1,000 search credits/month, no
  // card required. https://tavily.com
  TAVILY_API_KEY: z.string().optional(),

  // Optional paid contact-enrichment provider (Phase D). Never required:
  // the platform runs fully in free mode without it (PERMA §9).
  HUNTER_API_KEY: z.string().optional(),

  // preprocess: an env line left blank (KEY=) reads as "", not undefined —
  // without this, a blank enum value throws instead of falling back.
  AI_PROVIDER: z.preprocess(
    (v) => (v === "" ? undefined : v),
    z.enum(["kimi", "deepseek", "kie", "none"]).default("none"),
  ),
  // Optional: fail over to a second provider when the primary throws or
  // returns nothing. Must be a different value than AI_PROVIDER to matter.
  AI_FALLBACK_PROVIDER: z.preprocess(
    (v) => (v === "" ? undefined : v),
    z.enum(["kimi", "deepseek", "kie", "none"]).optional(),
  ),
  MOONSHOT_API_KEY: z.string().optional(),
  DEEPSEEK_API_KEY: z.string().optional(),

  // ── KIE.ai (model marketplace; one key for many underlying models) ────
  KIE_API_KEY: z.string().optional(),
  KIE_BASE_URL: z.string().default("https://api.kie.ai"),
  // Quality model: email drafts, follow-ups, research summaries.
  KIE_PRIMARY_MODEL: z.string().default("claude-sonnet-5-5"),
  // Cheaper/quicker model: claim extraction, reply classification.
  KIE_FAST_MODEL: z.string().default("claude-haiku-5-5"),
  // Explicit kill switch independent of AI_PROVIDER/API key presence.
  KIE_PROVIDER_ENABLED: z
    .string()
    .optional()
    .transform((v) => v === undefined || v === "1" || v === "true"),

  JOB_FETCH_TIMEOUT_MS: z.coerce.number().int().positive().default(15000),
  // Test-only: skip live website fetches so pipeline tests stay hermetic.
  // Never set this in production — website evidence is part of the record.
  DISCOVERY_SKIP_WEBSITE_FETCH: z
    .string()
    .optional()
    .transform((v) => v === "1" || v === "true"),
  JOB_MAX_ATTEMPTS: z.coerce.number().int().positive().default(3),
  DISCOVERY_USER_AGENT: z
    .string()
    .default("AISalesEngine/1.0 (+research bot; respects robots.txt)"),
});

export type Env = z.infer<typeof envSchema> & { driver: "sqlite" | "supabase" };

let cached: Env | null = null;

export function getEnv(): Env {
  if (cached) return cached;
  const parsed = envSchema.parse(process.env);
  const hasSupabase =
    !!parsed.NEXT_PUBLIC_SUPABASE_URL &&
    !!parsed.NEXT_PUBLIC_SUPABASE_ANON_KEY &&
    !!parsed.SUPABASE_SERVICE_ROLE_KEY;
  const driver = parsed.DATABASE_DRIVER ?? (hasSupabase ? "supabase" : "sqlite");
  if (driver === "supabase" && !hasSupabase) {
    throw new Error(
      "DATABASE_DRIVER=supabase requires NEXT_PUBLIC_SUPABASE_URL, NEXT_PUBLIC_SUPABASE_ANON_KEY and SUPABASE_SERVICE_ROLE_KEY. See .env.example.",
    );
  }
  cached = { ...parsed, driver };
  return cached;
}

/** Test hook: reset cached env between test suites. */
export function resetEnvCache(): void {
  cached = null;
}
