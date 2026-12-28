import { expect, test } from "@playwright/test";
import { CUSTOMER_SITE, widget } from "./helpers";

test("the widget works with the keyboard alone", async ({ page }) => {
  await page.goto(CUSTOMER_SITE);
  const w = widget(page);
  await expect(w.launcher).toBeVisible();

  await w.launcher.focus();
  await page.keyboard.press("Enter");
  await expect(w.input).toBeFocused();
  await expect(w.launcher).toHaveAttribute("aria-expanded", "true");

  await page.keyboard.type("How do I pair the app with my bike?");
  await page.keyboard.press("Enter");
  await expect(w.lastAnswer.locator(".meta-row")).toBeVisible();
  await expect(w.lastAnswer).toContainText(/pair/i);

  await page.keyboard.press("Escape");
  await expect(page.getByRole("dialog", { name: "Kitebird Help" })).toBeHidden();
  await expect(w.launcher).toBeFocused();
  await expect(w.launcher).toHaveAttribute("aria-expanded", "false");
});

test("the conversation survives a page reload in the same tab", async ({ page }) => {
  await page.goto(CUSTOMER_SITE);
  const w = widget(page);
  await w.launcher.click();
  await w.input.fill("Is it okay to ride in heavy rain?");
  await w.input.press("Enter");
  await expect(w.lastAnswer.locator(".meta-row")).toBeVisible();
  await page.reload();
  await widget(page).launcher.click();
  await expect(widget(page).log).toContainText("Is it okay to ride in heavy rain?");
});

test("a site that is not on the allowlist does not get the widget", async ({ page }) => {
  const warnings: string[] = [];
  page.on("console", (m) => warnings.push(m.text()));
  // Serve a page from an origin that is not allowed (127.0.0.1 is a different origin from localhost).
  await page.goto("http://127.0.0.1:3211/");
  await page.waitForTimeout(1500);
  await expect(page.locator("[data-kb-assistant]")).toHaveCount(0);
  // The console tells the site owner which address to add.
  expect(warnings.find((w) => w.includes("[support-assistant] not loaded"))).toContain("http://127.0.0.1:3211 is in its allowed origins");
});

test("an answer that finishes while the handoff form is open shows up back in the chat", async ({ page }) => {
  // Hold the answer back so the visitor can open the handoff form and return while it is pending.
  await page.route("**/api/chat", async (route) => {
    const response = await route.fetch();
    await new Promise((resolve) => setTimeout(resolve, 1500));
    await route.fulfill({ response });
  });
  await page.goto(CUSTOMER_SITE);
  const w = widget(page);
  await w.launcher.click();
  await w.input.fill("How do I pair the app with my bike?");
  await w.input.press("Enter");
  await page.getByRole("button", { name: "Talk to a person" }).first().click();
  await expect(page.getByRole("heading", { name: "Talk to a person" })).toBeVisible();
  await page.getByRole("button", { name: "Back to chat" }).click();
  await expect(w.lastAnswer.locator(".meta-row")).toBeVisible();
  await expect(w.lastAnswer).toContainText(/pair/i);
  await expect(widget(page).log.locator(".msg.bot")).toHaveCount(2); // greeting + answer
});
