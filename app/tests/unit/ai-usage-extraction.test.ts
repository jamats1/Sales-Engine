import { describe, expect, it } from "vitest";
import { extractTokenUsage } from "@/server/ai/usage";

describe("extractTokenUsage", () => {
  it("reads OpenAI-shaped usage (prompt_tokens/completion_tokens)", () => {
    expect(extractTokenUsage({ usage: { prompt_tokens: 120, completion_tokens: 45 } }))
      .toEqual({ inputTokens: 120, outputTokens: 45 });
  });

  it("reads Anthropic-shaped usage (input_tokens/output_tokens)", () => {
    expect(extractTokenUsage({ usage: { input_tokens: 300, output_tokens: 80 } }))
      .toEqual({ inputTokens: 300, outputTokens: 80 });
  });

  it("returns nulls when there is no usage field at all", () => {
    expect(extractTokenUsage({ choices: [] })).toEqual({ inputTokens: null, outputTokens: null });
  });

  it("returns nulls on null/non-object input instead of throwing", () => {
    expect(extractTokenUsage(null)).toEqual({ inputTokens: null, outputTokens: null });
    expect(extractTokenUsage(undefined)).toEqual({ inputTokens: null, outputTokens: null });
    expect(extractTokenUsage("not an object")).toEqual({ inputTokens: null, outputTokens: null });
  });

  it("returns nulls when usage fields are present but not numbers", () => {
    expect(extractTokenUsage({ usage: { prompt_tokens: "a lot", completion_tokens: null } }))
      .toEqual({ inputTokens: null, outputTokens: null });
  });
});
