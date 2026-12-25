import { defineConfig, devices } from "@playwright/test";

/**
 * E2E against the Docker-served SPA (SERVE_WEB=true), default http://localhost:8000.
 * Override with PLAYWRIGHT_BASE_URL (e.g. http://host.docker.internal:8000 from a container).
 */
const baseURL = process.env.PLAYWRIGHT_BASE_URL || "http://localhost:8000";

export default defineConfig({
  testDir: "./e2e",
  fullyParallel: false,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 1 : 0,
  workers: 1,
  reporter: process.env.CI ? [["list"], ["html", { open: "never" }]] : "list",
  timeout: 60_000,
  expect: { timeout: 15_000 },
  use: {
    baseURL,
    trace: "on-first-retry",
    screenshot: "only-on-failure",
    video: "retain-on-failure",
  },
  projects: [
    {
      name: "chromium",
      use: { ...devices["Desktop Chrome"] },
      testIgnore: /mobile-study\.spec\.ts/,
    },
    {
      name: "mobile-chrome",
      use: { ...devices["iPhone 13"] },
      testMatch: /mobile-study\.spec\.ts/,
    },
  ],
});
