import { defineConfig } from "@playwright/test";
export default defineConfig({
  testDir: "./tests/browser",
  use: {
    baseURL: "http://127.0.0.1:4173",
    viewport: { width: 1500, height: 1100 },
    trace: "retain-on-failure",
  },
  webServer: {
    command:
      "pnpm --filter @data-wysiwyg/playground exec vite preview --host 127.0.0.1 --port 4173",
    url: "http://127.0.0.1:4173",
    reuseExistingServer: !process.env.CI,
  },
  timeout: 40000,
});
