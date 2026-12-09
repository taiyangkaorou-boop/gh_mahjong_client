import { defineConfig } from "@playwright/test";

export default defineConfig({
  testDir: "./tests/e2e",
  timeout: 120000,
  workers: 1,
  use: { baseURL: "http://127.0.0.1:14173", channel: process.env.GBMJ_BROWSER_CHANNEL, headless: true },
  webServer: {
    command: "npm run dev -- --host 127.0.0.1 --port 14173 --strictPort --bypass-lock",
    url: "http://127.0.0.1:14173",
  },
});
