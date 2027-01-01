import { defineConfig, devices } from "@playwright/test";

const PORT = 4173;

/**
 * Browser tests against a real Laravel API with its own test database.
 * How to start everything: README.md, section "Browser tests".
 */
export default defineConfig({
  testDir: "e2e",
  globalSetup: "./e2e/global-setup.js",
  fullyParallel: false,
  workers: process.env.CI ? 2 : 4,
  retries: 0,
  timeout: 45_000,
  expect: { timeout: 10_000 },
  reporter: process.env.CI ? [["list"], ["html", { open: "never" }]] : [["list"]],
  use: {
    baseURL: `http://127.0.0.1:${PORT}`,
    trace: "retain-on-failure",
    // A browser that is already installed can be used instead of the one from "npx playwright install"
    launchOptions: process.env.E2E_CHROMIUM ? { executablePath: process.env.E2E_CHROMIUM } : {},
  },
  projects: [{ name: "chromium", use: { ...devices["Desktop Chrome"], viewport: { width: 1440, height: 900 } } }],
  webServer: {
    command: `npx vite build --logLevel warn && npx vite preview --host 127.0.0.1 --port ${PORT} --strictPort`,
    port: PORT,
    reuseExistingServer: false,
    env: { VITE_API_URL: process.env.E2E_API_URL || "http://127.0.0.1:8000/api/v1", VITE_USE_MOCK: "false" },
  },
});
