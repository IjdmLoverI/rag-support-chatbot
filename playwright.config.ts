import { defineConfig, devices } from "@playwright/test";

const APP_PORT = 3201;
const SITE_PORT = 3211;
const channel = process.env.PW_CHANNEL;

/** Deterministic test instance: fresh database, hashing embedder, extractive answers, demo admin. */
export const e2eEnv = {
  APP_URL: `http://localhost:${APP_PORT}`,
  CUSTOMER_SITE_URL: `http://localhost:${SITE_PORT}`,
  DATABASE_PATH: ".data/e2e.sqlite",
  // The main flow uploads the documents itself, so it starts from an empty database.
  DEMO_DATA: "false",
  EMBEDDINGS_PROVIDER: "hash",
  LLM_PROVIDER: "demo",
  DEMO_STREAM_DELAY_MS: "4",
  ADMIN_EMAIL: "admin@kitebird.example",
  ADMIN_PASSWORD: "demo-admin-2026",
  SESSION_SECRET: "e2e-session-secret-0123456789abcdef",
  WIDGET_ALLOWED_ORIGINS: `http://localhost:${SITE_PORT}`,
  RATE_LIMIT_PER_MINUTE: "300",
  LOG_LEVEL: "warn",
};

export default defineConfig({
  testDir: "./e2e",
  testIgnore: ["**/screenshots.spec.ts"],
  fullyParallel: false,
  workers: 1,
  retries: process.env.CI ? 1 : 0,
  timeout: 60_000,
  expect: { timeout: 15_000 },
  reporter: process.env.CI ? [["list"], ["html", { open: "never" }]] : "list",
  use: {
    baseURL: `http://localhost:${APP_PORT}`,
    trace: "retain-on-failure",
    ...(channel ? { channel } : {}),
  },
  projects: [
    { name: "desktop", use: { ...devices["Desktop Chrome"], ...(channel ? { channel } : {}) }, testIgnore: ["**/*.mobile.spec.ts", "**/screenshots.spec.ts"] },
    { name: "mobile", use: { ...devices["Pixel 7"], ...(channel ? { channel } : {}) }, testMatch: ["**/*.mobile.spec.ts"] },
  ],
  webServer: [
    {
      command: `${process.env.PW_SKIP_BUILD ? "" : "npm run build && "}node scripts/reset-db.mjs && npm run start`,
      url: `http://localhost:${APP_PORT}/api/health`,
      reuseExistingServer: false,
      timeout: 300_000,
      env: { ...(process.env as Record<string, string>), ...e2eEnv },
      stdout: "ignore",
      stderr: "pipe",
    },
    {
      command: "node scripts/customer-site.mjs",
      url: `http://localhost:${SITE_PORT}`,
      reuseExistingServer: false,
      env: { ...(process.env as Record<string, string>), APP_URL: `http://localhost:${APP_PORT}`, CUSTOMER_SITE_PORT: String(SITE_PORT) },
    },
  ],
});
