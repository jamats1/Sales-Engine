/**
 * classifySendError is shared by sendCampaignStep (send.ts) and
 * replyToThreadAction (email-actions.ts) — previously duplicated inline as
 * an identical regex in both places, now extracted to one tested function.
 * Found during the production acceptance audit alongside the missing
 * try/catch in replyToThreadAction, which this function's result feeds.
 */
import { describe, expect, it } from "vitest";
import { classifySendError } from "@/server/email/guards";

describe("classifySendError", () => {
  it("flags credential/auth-sounding SMTP errors as auth-like", () => {
    expect(classifySendError(new Error("Invalid login: 535 authentication failed")).authLike).toBe(true);
    expect(classifySendError(new Error("invalid_grant: token expired")).authLike).toBe(true);
    expect(classifySendError(new Error("Missing credentials for PLAIN")).authLike).toBe(true);
  });

  it("does not flag a transient connection error as auth-like", () => {
    const result = classifySendError(new Error("Connection closed unexpectedly"));
    expect(result.authLike).toBe(false);
    expect(result.message).toContain("Connection closed unexpectedly");
  });

  it("handles a non-Error throw without crashing", () => {
    const result = classifySendError("a plain string, not an Error instance");
    expect(result.message).toBe("Could not send — unknown error.");
    expect(result.authLike).toBe(false);
  });

  it("truncates very long error messages", () => {
    const result = classifySendError(new Error("x".repeat(1000)));
    expect(result.message.length).toBeLessThanOrEqual(200);
  });
});
