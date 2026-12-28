import { afterEach, describe, expect, it } from "vitest";
import { GET as retrieval } from "@/app/api/admin/retrieval/route";
import { POST as chat } from "@/app/api/chat/route";
import { EXAMPLE_ADMIN_PASSWORD } from "@/lib/config";
import { setContainerForTests, type Container } from "@/lib/container";
import { testContainer, withSamples } from "../support/container";
import { adminCookie, adminRequest, CUSTOMER, post } from "./helpers";

let container: Container | undefined;

afterEach(() => {
  container?.repo.close();
  setContainerForTests(undefined);
});

async function status(response: Promise<Response>): Promise<number> {
  const r = await response;
  await r.text();
  return r.status;
}

const ask = (message: string, ip: string, botId = "kitebird") =>
  status(chat(post("/api/chat", { botId, message }, { origin: CUSTOMER, "cf-connecting-ip": ip })));

describe("the daily message budget", () => {
  it("is not used up by requests that never reach the model", async () => {
    container = testContainer({ env: { CHAT_DAILY_LIMIT: "2", CLIENT_IP_HEADER: "cf-connecting-ip" } });
    await withSamples(container, ["faq.md"]);
    for (let i = 0; i < 3; i++) {
      expect(await ask("  ", "198.51.100.1")).toBe(400);
      expect(await ask("x".repeat(1001), "198.51.100.1")).toBe(413);
      expect(await ask("Hi", "198.51.100.1", "nobody")).toBe(404);
    }
    expect(await ask("Can I ride in the rain?", "198.51.100.2")).toBe(200);
  });

  it("counts one IPv6 connection as one visitor", async () => {
    container = testContainer({ env: { RATE_LIMIT_PER_MINUTE: "2", CLIENT_IP_HEADER: "cf-connecting-ip" } });
    await withSamples(container, ["faq.md"]);
    const statuses: number[] = [];
    for (let i = 1; i <= 3; i++) statuses.push(await ask("Can I ride in the rain?", `2001:db8:1:2::${i}`));
    expect(statuses).toEqual([200, 200, 429]);
  });
});

describe("the message length limit on a public demo", () => {
  it("is applied before the slow masking patterns", async () => {
    container = testContainer({ env: { PUBLIC_DEMO: "true" } });
    await container.ready;
    const started = performance.now();
    expect(await ask("a".repeat(31_000), "198.51.100.1")).toBe(413);
    expect(performance.now() - started).toBeLessThan(200);
  });
});

describe("the search playground", () => {
  const search = (password?: string) => retrieval(adminRequest("/api/admin/retrieval?q=rain", {}, adminCookie(password ? { password } : {})));

  it("is rate limited on a public demo only", async () => {
    container = testContainer({ env: { PUBLIC_DEMO: "true", ADMIN_PASSWORD: EXAMPLE_ADMIN_PASSWORD, RATE_LIMIT_PER_MINUTE: "2" } });
    await withSamples(container, ["faq.md"]);
    const statuses: number[] = [];
    for (let i = 0; i < 3; i++) statuses.push((await search(EXAMPLE_ADMIN_PASSWORD)).status);
    expect(statuses).toEqual([200, 200, 429]);
    container.repo.close();

    container = testContainer({ env: { RATE_LIMIT_PER_MINUTE: "2" } });
    await withSamples(container, ["faq.md"]);
    for (let i = 0; i < 3; i++) expect((await search()).status).toBe(200);
  });
});
