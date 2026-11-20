import { getEnv, type Env } from "@/env";
import { OpenAiCompatibleProvider } from "./providers/openai-compatible";
import { KieProvider } from "./providers/kie";
import { FallbackAiProvider } from "./providers/fallback";
import type { AiProvider } from "./types";

class NoopAiProvider implements AiProvider {
  readonly name = "none";
  isConfigured(): boolean {
    return true;
  }
  setupHint(): string | null {
    return null;
  }
  async extractClaims() {
    return [];
  }
  async complete(): Promise<string | null> {
    return null;
  }
}

function buildProvider(key: Env["AI_PROVIDER"], env: Env): AiProvider {
  switch (key) {
    case "kimi":
      return new OpenAiCompatibleProvider(
        "kimi", env.MOONSHOT_API_KEY, "https://api.moonshot.cn/v1", "kimi-k2-0905-preview",
      );
    case "deepseek":
      return new OpenAiCompatibleProvider(
        "deepseek", env.DEEPSEEK_API_KEY, "https://api.deepseek.com", "deepseek-chat",
      );
    case "kie":
      return new KieProvider(
        env.KIE_PROVIDER_ENABLED ? env.KIE_API_KEY : undefined,
        env.KIE_BASE_URL,
        env.KIE_PRIMARY_MODEL,
        env.KIE_FAST_MODEL,
      );
    default:
      return new NoopAiProvider();
  }
}

/**
 * Active AI provider from env. Default "none": deterministic scoring only.
 * When AI_FALLBACK_PROVIDER names a different provider, failures or empty
 * results from the primary fail over to it (see providers/fallback.ts).
 */
export function getAiProvider(): AiProvider {
  const env = getEnv();
  const primary = buildProvider(env.AI_PROVIDER, env);
  const fallbackKey = env.AI_FALLBACK_PROVIDER;
  if (!fallbackKey || fallbackKey === env.AI_PROVIDER || fallbackKey === "none") return primary;
  return new FallbackAiProvider(primary, buildProvider(fallbackKey, env));
}
