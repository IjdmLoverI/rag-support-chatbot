import { afterEach, describe, expect, it } from "vitest";
import { GET as listDocuments } from "@/app/api/admin/documents/route";
import { POST as login } from "@/app/api/admin/login/route";
import { createSessionToken, SESSION_COOKIE, sessionVersion } from "@/lib/auth/session";
import { EXAMPLE_ADMIN_PASSWORD, EXAMPLE_SESSION_SECRET } from "@/lib/config";
import { setContainerForTests, type Container } from "@/lib/container";
import { testContainer } from "../support/container";
import { APP, post } from "./helpers";

let container: Container | undefined;

afterEach(() => {
  container?.repo.close();
  setContainerForTests(undefined);
});

const EMAIL = "admin@kitebird.example";
const signIn = (password: string, headers: Record<string, string>) => login(post("/api/admin/login", { email: EMAIL, password }, headers));

describe("the password and secret printed in this repository", () => {
  it.each<[string, Record<string, string>]>([
    ["a public Host", { host: "support.shop.example" }],
    ["a proxy that rewrites Host", { host: "127.0.0.1:3310", "x-forwarded-host": "support.shop.example" }],
    ["a browser on a public page", { host: "support.shop.example", origin: "https://support.shop.example" }],
  ])("do not sign anyone in through %s", async (_name, headers) => {
    container = testContainer({ env: { ADMIN_PASSWORD: EXAMPLE_ADMIN_PASSWORD } });
    await container.ready;
    const response = await signIn(EXAMPLE_ADMIN_PASSWORD, headers);
    expect(response.status).toBe(403);
    expect(response.headers.get("set-cookie")).toBeNull();
  });

  it("work on localhost", async () => {
    container = testContainer({ env: { ADMIN_PASSWORD: EXAMPLE_ADMIN_PASSWORD } });
    await container.ready;
    for (const host of ["localhost:3310", "127.0.0.1:3310", "[::1]:3310"]) {
      expect((await signIn(EXAMPLE_ADMIN_PASSWORD, { host, origin: APP })).status, host).toBe(200);
    }
  });

  it("cannot be used to forge a session from outside", async () => {
    container = testContainer({ env: { ADMIN_PASSWORD: "an-own-long-password", SESSION_SECRET: EXAMPLE_SESSION_SECRET } });
    await container.ready;
    const version = sessionVersion(EXAMPLE_SESSION_SECRET, { email: EMAIL, password: "an-own-long-password" }, 0);
    const cookie = `${SESSION_COOKIE}=${createSessionToken(EMAIL, EXAMPLE_SESSION_SECRET, Date.now(), version)}`;
    const list = (host: string) => listDocuments(new Request(`${APP}/api/admin/documents`, { headers: { cookie, host } }));
    expect((await list("support.shop.example")).status).toBe(401);
    expect((await list("localhost:3310")).status).toBe(200);
  });

  it("do not matter once both are replaced", async () => {
    container = testContainer({ env: { ADMIN_PASSWORD: "an-own-long-password" } });
    await container.ready;
    expect((await signIn("an-own-long-password", { host: "support.shop.example" })).status).toBe(200);
  });
});
