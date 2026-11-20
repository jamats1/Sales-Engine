import { describe, expect, it } from "vitest";
import { computeLifecyclePhase } from "@/server/email/lifecycle-label";

describe("computeLifecyclePhase", () => {
  it("returns null for any non-active status, regardless of recipients", () => {
    for (const status of ["draft", "pending_approval", "scheduled", "paused", "completed", "cancelled", "failed"] as const) {
      expect(computeLifecyclePhase(status, 10, 5)).toBeNull();
    }
  });

  it("returns null for an active campaign with zero recipients - nothing to add beyond the status badge", () => {
    expect(computeLifecyclePhase("active", 0, 0)).toBeNull();
  });

  it("returns 'Sending' when at least one recipient still has a step pending", () => {
    expect(computeLifecyclePhase("active", 10, 1)).toBe("Sending");
    expect(computeLifecyclePhase("active", 100, 99)).toBe("Sending");
  });

  it("returns 'Listening for replies' when every recipient has reached a terminal state", () => {
    expect(computeLifecyclePhase("active", 10, 0)).toBe("Listening for replies");
  });
});
