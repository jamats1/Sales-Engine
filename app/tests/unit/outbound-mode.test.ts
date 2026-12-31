import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { resetEnvCache } from "@/env";
import { isOutboundSendingEnabled, OUTBOUND_PAUSED_MESSAGE } from "@/server/email/outbound-mode";

vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));

const originalFlag = process.env.OUTBOUND_SENDING_ENABLED;

beforeEach(() => {
  process.env.DATABASE_DRIVER = "sqlite";
  process.env.SESSION_SECRET ||= "test-secret-0123456789abcdef";
  resetEnvCache();
});

afterEach(() => {
  if (originalFlag === undefined) delete process.env.OUTBOUND_SENDING_ENABLED;
  else process.env.OUTBOUND_SENDING_ENABLED = originalFlag;
  resetEnvCache();
});

describe("interactive outbound email gate", () => {
  it("defaults to enabled when the flag is unset", () => {
    delete process.env.OUTBOUND_SENDING_ENABLED;
    resetEnvCache();
    expect(isOutboundSendingEnabled()).toBe(true);
  });

  it("is disabled only when explicitly set to false", () => {
    process.env.OUTBOUND_SENDING_ENABLED = "false";
    resetEnvCache();
    expect(isOutboundSendingEnabled()).toBe(false);
  });

  it("rejects manual replies and forwards before touching any data", async () => {
    process.env.OUTBOUND_SENDING_ENABLED = "false";
    resetEnvCache();
    const { forwardMessageAction, replyToThreadAction } = await import("@/server/email-actions");
    const fd = new FormData();

    const reply = await replyToThreadAction("00000000-0000-0000-0000-000000000001", fd);
    expect(reply).toEqual({ error: OUTBOUND_PAUSED_MESSAGE });

    const forward = await forwardMessageAction("00000000-0000-0000-0000-000000000002", fd);
    expect(forward).toEqual({ error: OUTBOUND_PAUSED_MESSAGE });
  });
});
