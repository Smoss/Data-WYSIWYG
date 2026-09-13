import { defineConfig } from "@playwright/test";
export default defineConfig({
  testDir: "./tests/browser",
  forbidOnly: !!process.env.CI,
  workers: process.env.CI ? 1 : undefined,
  reporter: process.env.CI ? [["list"], ["html", { open: "never" }]] : "list",
  use: {
    baseURL: "http://127.0.0.1:4173",
    viewport: { width: 1500, height: 1100 },
    trace: "retain-on-failure",
  },
  webServer: {
    command: "node scripts/playground.mjs --preview",
    url: "http://127.0.0.1:4173",
    reuseExistingServer: false,
    env: { DASHBOARD_API_PORT: "4174", DASHBOARD_DB_PATH: ":memory:" },
  },
  timeout: 40000,
});
