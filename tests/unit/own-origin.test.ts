import { afterEach, describe, expect, it, vi } from "vitest";
import { send } from "@/components/admin/send";
import { isOwnOrigin } from "@/lib/http/request";

const APP = "http://localhost:3310";
const request = (headers: Record<string, string>) => new Request(`${APP}/api/admin/login`, { method: "POST", headers });

describe("isOwnOrigin", () => {
  it("accepts APP_URL, the address the visitor actually opened, and calls without an Origin", () => {
    expect(isOwnOrigin(request({ origin: APP, host: "app:3201" }), APP)).toBe(true);
    // The same server opened as 127.0.0.1 used to refuse its own sign-in form and widget.
    expect(isOwnOrigin(request({ origin: "http://127.0.0.1:3310", host: "127.0.0.1:3310" }), APP)).toBe(true);
    expect(isOwnOrigin(request({ host: "localhost:3310" }), APP)).toBe(true);
  });

  it("refuses other sites, other ports and opaque origins", () => {
    for (const origin of ["https://evil.example", "http://localhost:3311", "http://localhost:3310.evil.example", "null"]) {
      expect(isOwnOrigin(request({ origin, host: "localhost:3310" }), APP), origin).toBe(false);
    }
  });
});

describe("send", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("turns a server refusal or a lost connection into a message instead of throwing", async () => {
    vi.stubGlobal("fetch", async () => Response.json({ message: "This public demo is read-only." }, { status: 403 }));
    expect(await send("/x")).toMatchObject({ ok: false, message: "This public demo is read-only." });
    vi.stubGlobal("fetch", async () => {
      throw new TypeError("Failed to fetch");
    });
    const lost = await send("/x");
    expect(lost.ok).toBe(false);
    expect(lost.message).toMatch(/Could not reach the server/);
  });
});
