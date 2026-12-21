import { spawn, type ChildProcess } from "node:child_process";
import path from "node:path";
import { afterAll, beforeAll, expect, it } from "vitest";

const BASE = "http://127.0.0.1:3298";
let server: ChildProcess;

beforeAll(async () => {
  server = spawn(process.execPath, [path.resolve(import.meta.dirname, "../../scripts/customer-site.mjs")], {
    env: { ...process.env, CUSTOMER_SITE_PORT: "3298", APP_URL: "https://assistant.example.com" },
    stdio: ["ignore", "pipe", "inherit"],
  });
  await new Promise((resolve) => server.stdout?.once("data", resolve));
});
afterAll(() => {
  server.kill();
});

it("serves the store with the widget of APP_URL and survives malformed addresses", async () => {
  expect(await (await fetch(BASE)).text()).toContain('src="https://assistant.example.com/widget.js"');
  for (const address of ["/%", "//", "/missing.html"]) expect((await fetch(BASE + address)).status, address).toBe(404);
  expect((await fetch(`${BASE}/..%2fpackage.json`)).status).toBe(403);
  expect((await fetch(BASE)).status).toBe(200);
});
