import { expect, test } from "@playwright/test";
import { CUSTOMER_SITE, expectNoSeriousA11yIssues, widget } from "./helpers";

test("on a phone the widget opens full screen and works as a modal", async ({ page }) => {
  await page.goto(CUSTOMER_SITE);
  const w = widget(page);
  await w.launcher.click();

  const dialog = page.getByRole("dialog", { name: "Kitebird Help" });
  await expect(dialog).toBeVisible();
  await expect(dialog).toHaveAttribute("aria-modal", "true");
  const viewport = page.viewportSize();
  // Poll: the opening animation scales the panel for a moment.
  await expect.poll(async () => Math.round((await dialog.boundingBox())?.width ?? 0)).toBe(viewport?.width);
  await expect.poll(async () => Math.round((await dialog.boundingBox())?.height ?? 0)).toBe(viewport?.height);
  expect(await page.evaluate(() => document.documentElement.style.overflow)).toBe("hidden");

  await w.input.fill("Do you ship to Canada?");
  await w.input.press("Enter");
  await expect(w.lastAnswer.locator(".meta-row")).toBeVisible();
  await expectNoSeriousA11yIssues(page, "mobile widget");

  await page.getByRole("button", { name: "Close chat" }).click();
  await expect(dialog).toBeHidden();
  expect(await page.evaluate(() => document.documentElement.style.overflow)).toBe("");
});
