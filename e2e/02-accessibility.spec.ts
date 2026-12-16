import { expect, test } from "@playwright/test";
import { ask, CUSTOMER_SITE, expectNoSeriousA11yIssues, signIn, widget } from "./helpers";

test.describe("axe: no serious or critical issues", () => {
  test("customer site with the widget closed and open, mid-conversation", async ({ page }) => {
    await page.goto(CUSTOMER_SITE);
    await expect(widget(page).launcher).toBeVisible();
    await expectNoSeriousA11yIssues(page, "customer site");
    await widget(page).launcher.click();
    await ask(page, "What does error E04 mean?");
    await expectNoSeriousA11yIssues(page, "customer site with an answer in the widget");
    await page.getByRole("button", { name: "Talk to a person" }).first().click();
    await expectNoSeriousA11yIssues(page, "widget handoff form");
  });

  test("hosted chat page and the overview", async ({ page }) => {
    await page.goto("/chat");
    await expect(widget(page).input).toBeVisible();
    await ask(page, "Can I return a bike I've ridden?");
    await expectNoSeriousA11yIssues(page, "/chat");
    await page.goto("/");
    await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
    await expectNoSeriousA11yIssues(page, "/");
  });

  test("admin pages", async ({ page }) => {
    await page.goto("/admin/login");
    await expectNoSeriousA11yIssues(page, "/admin/login");
    await signIn(page);
    for (const path of ["/admin", "/admin/documents", "/admin/conversations", "/admin/inbox", "/admin/outbox", "/admin/settings"]) {
      await page.goto(path);
      await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
      await expectNoSeriousA11yIssues(page, path);
    }
    await page.goto("/admin/conversations");
    await page.getByRole("table").getByRole("link").first().click();
    // "Conversation" would also match the list page's "Conversations" heading, so wait for the detail page itself.
    await page.waitForURL(/\/admin\/conversations\/[^/?]+$/);
    await expect(page.getByRole("heading", { level: 1, name: "Conversation", exact: true })).toBeVisible();
    await expectNoSeriousA11yIssues(page, "conversation detail");

    await page.goto("/admin/documents");
    await page.getByTestId("document-row").filter({ hasText: "Glide Quick Start" }).getByRole("link").first().click();
    await expect(page.getByRole("heading", { level: 2, name: "Chunks" })).toBeVisible();
    await expectNoSeriousA11yIssues(page, "document detail");

    await page.getByRole("link", { name: "Public source view" }).nth(1).click();
    await expect(page.getByText("cited passage")).toBeVisible();
    await expectNoSeriousA11yIssues(page, "source page");
  });
});
