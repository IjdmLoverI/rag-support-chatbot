import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { EXAMPLE_ADMIN_PASSWORD, EXAMPLE_SESSION_SECRET, loadConfig } from "@/lib/config";

const publicProd = {
  NODE_ENV: "production",
  APP_URL: "https://help.kitebird.example",
  ADMIN_EMAIL: "owner@kitebird.example",
  ADMIN_PASSWORD: "correct-horse-battery-staple",
  SESSION_SECRET: "9f2c4e7a1b3d5f60718293a4b5c6d7e8f9a0b1c2d3e4f5a6",
};

describe("loadConfig in production", () => {
  it("starts a public deployment with real secrets", () => {
    expect(loadConfig(publicProd).isProduction).toBe(true);
  });

  it.each([
    ["the example session secret", { SESSION_SECRET: EXAMPLE_SESSION_SECRET }, /example value/],
    ["no session secret", { SESSION_SECRET: "" }, /SESSION_SECRET is not set/],
    ["a short session secret", { SESSION_SECRET: "too-short" }, /shorter than 32/],
    ["the demo admin password", { ADMIN_PASSWORD: EXAMPLE_ADMIN_PASSWORD }, /demo password/],
    ["a short admin password", { ADMIN_PASSWORD: "hunter2" }, /shorter than 12/],
  ])("refuses %s on a public URL", (_label, override, message) => {
    expect(() => loadConfig({ ...publicProd, ...override })).toThrow(message);
  });

  it("keeps the demo values working for a local production build", () => {
    const local = { NODE_ENV: "production", APP_URL: "http://localhost:3201", ADMIN_PASSWORD: EXAMPLE_ADMIN_PASSWORD, SESSION_SECRET: EXAMPLE_SESSION_SECRET };
    expect(loadConfig(local).ADMIN_PASSWORD).toBe(EXAMPLE_ADMIN_PASSWORD);
    expect(() => loadConfig({ ...local, APP_URL: "http://127.0.0.1:3201" })).not.toThrow();
  });

  it("knows the values .env.example actually publishes", () => {
    const example = readFileSync(path.resolve(import.meta.dirname, "..", "..", ".env.example"), "utf8");
    expect(example).toContain(`ADMIN_PASSWORD=${EXAMPLE_ADMIN_PASSWORD}
`);
    expect(example).toContain(`SESSION_SECRET=${EXAMPLE_SESSION_SECRET}
`);
  });

  it("does not apply outside production", () => {
    expect(() => loadConfig({ ...publicProd, NODE_ENV: "development", ADMIN_PASSWORD: EXAMPLE_ADMIN_PASSWORD })).not.toThrow();
  });
});
