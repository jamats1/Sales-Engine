import { getEnv } from "@/env";
import { OpenAiCompatibleProvider } from "./providers/openai-compatible";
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

/** Active AI provider from env. Default "none": deterministic scoring only. */
export function getAiProvider(): AiProvider {
  const env = getEnv();
  switch (env.AI_PROVIDER) {
    case "kimi":
      return new OpenAiCompatibleProvider(
        "kimi", env.MOONSHOT_API_KEY, "https://api.moonshot.cn/v1", "kimi-k2-0905-preview",
      );
    case "deepseek":
      return new OpenAiCompatibleProvider(
        "deepseek", env.DEEPSEEK_API_KEY, "https://api.deepseek.com", "deepseek-chat",
      );
    default:
      return new NoopAiProvider();
  }
}
