import { expect, test } from "@playwright/test";

// The router-state header tells Next the (panel) layout is already on screen, so it renders only
// the page segment. Each page must check the session itself, or this request reads its data.
const PAGE_ONLY_TREE = encodeURIComponent(
  JSON.stringify(["", { children: ["admin", { children: ["(panel)", { children: ["__PAGE__", {}] }] }] }]),
);

test.describe("admin pages without a session", () => {
  for (const path of ["/admin", "/admin/inbox", "/admin/outbox", "/admin/conversations", "/admin/documents", "/admin/settings"]) {
    test(`${path} leaks nothing to a page-only RSC request`, async ({ request }) => {
      const response = await request.get(path, {
        headers: { RSC: "1", "Next-Router-State-Tree": PAGE_ONLY_TREE },
        maxRedirects: 0,
      });
      expect(response.status(), `${path} answered ${response.status()}`).toBeGreaterThanOrEqual(300);
      expect(response.status()).toBeLessThan(400);
      expect(response.headers().location).toMatch(/\/admin\/login$/);
      const body = await response.text();
      expect(body).not.toContain("visitor@example.com");
      expect(body).not.toMatch(/KB-\d{4}/);
    });
  }

  test("a forged cookie is turned away the same way", async ({ request }) => {
    const forged = `${Buffer.from(JSON.stringify({ sub: "x", exp: 9_999_999_999 })).toString("base64url")}.not-a-signature`;
    const response = await request.get("/admin/inbox", {
      headers: { RSC: "1", "Next-Router-State-Tree": PAGE_ONLY_TREE, cookie: `ragbot_admin=${forged}` },
      maxRedirects: 0,
    });
    expect(response.status()).toBe(307);
    expect(await response.text()).not.toContain("visitor@example.com");
  });
});
