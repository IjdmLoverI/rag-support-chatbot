import { afterEach, describe, expect, it, vi } from "vitest";
import { adminPageContainer } from "@/lib/auth/guard";
import { SESSION_COOKIE } from "@/lib/auth/session";
import { EXAMPLE_ADMIN_PASSWORD } from "@/lib/config";
import { setContainerForTests, type Container } from "@/lib/container";
import { adminCookie } from "../api/helpers";
import { testContainer } from "../support/container";

vi.mock("next/headers", () => ({
  cookies: async () => ({ get: () => ({ value: adminCookie({ password: EXAMPLE_ADMIN_PASSWORD }).slice(SESSION_COOKIE.length + 1) }) }),
  headers: async () => new Headers({ host: "localhost:3201" }),
}));

let container: Container | undefined;

afterEach(() => {
  container?.repo.close();
  setContainerForTests(undefined);
});

describe("the data admin pages get", () => {
  it.each([
    ["true", "Hidden on the public demo"],
    ["false", "My secret question"],
  ])("with PUBLIC_DEMO=%s", async (PUBLIC_DEMO, question) => {
    container = testContainer({ env: { PUBLIC_DEMO, ADMIN_PASSWORD: EXAMPLE_ADMIN_PASSWORD } });
    await container.ready;
    await container.handoff.createTicket({ botId: "kitebird", conversationId: null, email: "v***@example.com", name: null, question: "My secret question" });
    const { repo } = await adminPageContainer();
    expect((await repo.listTickets()).map((t) => t.question)).toEqual([question]);
  });
});
