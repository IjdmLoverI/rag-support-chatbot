import { afterEach, describe, expect, it } from "vitest";
import { GET as listDocuments } from "@/app/api/admin/documents/route";
import { POST as login } from "@/app/api/admin/login/route";
import { POST as logout } from "@/app/api/admin/logout/route";
import { setContainerForTests, type Container } from "@/lib/container";
import { testContainer } from "../support/container";
import { adminCookie, adminRequest, APP, post } from "./helpers";

let container: Container | undefined;

afterEach(() => {
  container?.repo.close();
  setContainerForTests(undefined);
});

const list = (cookie: string) => listDocuments(adminRequest("/api/admin/documents", {}, cookie));

async function signIn(): Promise<string> {
  const response = await login(post("/api/admin/login", { email: "admin@kitebird.example", password: "test-password" }, { origin: APP }));
  expect(response.status).toBe(200);
  return (response.headers.get("set-cookie") ?? "").split(";")[0] as string;
}

describe("admin sessions can be revoked", () => {
  it("sign-out ends the session, including any copy of the cookie", async () => {
    container = testContainer();
    await container.ready;
    const cookie = await signIn();
    const copied = cookie;
    expect((await list(cookie)).status).toBe(200);

    const out = await logout(adminRequest("/api/admin/logout", { method: "POST" }, cookie));
    expect(out.headers.get("set-cookie")).toMatch(/Max-Age=0/);
    expect((await list(copied)).status).toBe(401);

    const fresh = await signIn();
    expect((await list(fresh)).status).toBe(200);
  });

  it("an anonymous sign-out request cannot sign the admin out", async () => {
    container = testContainer();
    await container.ready;
    const cookie = await signIn();
    await logout(post("/api/admin/logout", {}, { origin: APP }));
    await logout(adminRequest("/api/admin/logout", { method: "POST" }, `${cookie}x`));
    expect((await list(cookie)).status).toBe(200);
  });

  it("changing the admin password or email ends existing sessions", async () => {
    container = testContainer();
    await container.ready;
    const cookie = adminCookie();
    expect((await list(cookie)).status).toBe(200);
    container.repo.close();

    container = testContainer({ env: { ADMIN_PASSWORD: "a-new-password-after-a-leak" } });
    await container.ready;
    expect((await list(cookie)).status).toBe(401);
    container.repo.close();

    container = testContainer({ env: { ADMIN_EMAIL: "owner@kitebird.example" } });
    await container.ready;
    expect((await list(cookie)).status).toBe(401);
  });

  it("caps failed sign-ins across all addresses, so rotating addresses does not buy more guesses", async () => {
    container = testContainer({ env: { CLIENT_IP_HEADER: "cf-connecting-ip" } });
    await container.ready;
    const attempt = (password: string, i: number) =>
      login(post("/api/admin/login", { email: "admin@kitebird.example", password }, { origin: APP, "cf-connecting-ip": `198.51.100.${i}` }));
    const statuses: number[] = [];
    for (let i = 0; i < 301; i++) statuses.push((await attempt(`guess-${i}`, i)).status);
    expect(statuses.slice(0, 300).every((s) => s === 401)).toBe(true);
    expect(statuses[300]).toBe(429);
  });

  it("rejects a validly signed token for another account", async () => {
    container = testContainer();
    await container.ready;
    expect((await list(adminCookie({ email: "someone@else.example" }))).status).toBe(401);
  });
});
