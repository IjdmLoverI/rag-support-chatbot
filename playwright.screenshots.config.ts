import { defineConfig, devices } from "@playwright/test";

/**
 * Renders the README screenshots into docs/screenshots against a seeded demo database
 * (sample docs plus two weeks of replayed conversations). Run with `npm run screenshots`.
 */
const channel = process.env.PW_CHANNEL;
const env = {
  ...(process.env as Record<string, string>),
  APP_URL: "http://localhost:3201",
  CUSTOMER_SITE_URL: "http://localhost:3211",
  DATABASE_PATH: ".data/screens.sqlite",
  DEMO_DATA: "true",
  LLM_PROVIDER: "demo",
  DEMO_STREAM_DELAY_MS: "0",
  ADMIN_EMAIL: "admin@kitebird.example",
  ADMIN_PASSWORD: "demo-admin-2026",
  SESSION_SECRET: "screens-session-secret-0123456789abcdef",
  WIDGET_ALLOWED_ORIGINS: "http://localhost:3211",
  LOG_LEVEL: "warn",
};

export default defineConfig({
  testDir: "./e2e",
  testMatch: ["**/screenshots.spec.ts"],
  workers: 1,
  timeout: 120_000,
  reporter: "list",
  use: { baseURL: "http://localhost:3201", ...devices["Desktop Chrome"], ...(channel ? { channel } : {}), viewport: { width: 1440, height: 900 }, colorScheme: "light" },
  webServer: [
    {
      command: `${process.env.PW_SKIP_BUILD ? "" : "npm run build && "}node scripts/reset-db.mjs && npm run start`,
      url: "http://localhost:3201/api/health",
      reuseExistingServer: false,
      timeout: 600_000,
      env,
      stdout: "ignore",
      stderr: "pipe",
    },
    {
      command: "node scripts/customer-site.mjs",
      url: "http://localhost:3211",
      reuseExistingServer: false,
      env: { ...(process.env as Record<string, string>), APP_URL: "http://localhost:3201" },
    },
  ],
});
