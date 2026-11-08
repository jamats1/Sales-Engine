import { defineConfig } from "@playwright/test";

/**
 * Browser-level smoke tests (Chromium only). Run with:
 *   npm run test:browser
 * which enforces `npm run build` first (boot-server runs `next start`).
 */
export default defineConfig({
  testDir: "./tests/browser",
  testMatch: "*.spec.ts",
  timeout: 60_000,
  retries: 0,
  workers: 1, // single brand-cookie session per test; keep runs serial
  reporter: [["list"]],
  use: {
    baseURL: "http://127.0.0.1:4789",
    headless: true,
  },
  webServer: {
    command: "npx tsx tests/browser/boot-server.ts",
    port: 4789,
    timeout: 240_000,
    reuseExistingServer: false,
  },
});
