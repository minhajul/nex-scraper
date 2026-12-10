import { defineConfig, devices } from "@playwright/test";

/**
 * Browser smoke tests against a running stack: `make run` (or `make forward`), then `make e2e`.
 * They sign up as a throwaway account; `make e2e` deletes those accounts afterwards.
 */
export default defineConfig({
  testDir: "e2e",
  timeout: 90_000,
  retries: 0,
  reporter: "list",
  use: {
    baseURL: process.env.BASE_URL || "http://localhost:3000",
    trace: "retain-on-failure",
  },
  projects: [{ name: "chromium", use: { ...devices["Desktop Chrome"] } }],
});
