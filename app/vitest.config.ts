import { defineConfig } from "vitest/config";
import path from "node:path";

export default defineConfig({
  resolve: {
    alias: { "@": path.resolve(__dirname, "src") },
  },
  test: {
    environment: "node",
    include: ["tests/**/*.test.ts"],
    testTimeout: 120_000,
    hookTimeout: 120_000,
    // Production runs Vercel-only with outbound sending paused. Existing
    // email-action tests exercise the normal send path with a mocked adapter,
    // so the test environment explicitly enables it; the paused path is
    // covered by tests/unit/outbound-mode.test.ts and live action checks.
    env: {
      OUTBOUND_SENDING_ENABLED: "true",
    },
  },
});
