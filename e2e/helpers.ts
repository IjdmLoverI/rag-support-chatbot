import { readdirSync } from "node:fs";
import path from "node:path";
import AxeBuilder from "@axe-core/playwright";
import { expect, type Page } from "@playwright/test";

export const CUSTOMER_SITE = "http://localhost:3211";
export const SAMPLE_DIR = path.resolve(import.meta.dirname, "..", "samples", "help-centre");
export const SAMPLE_FILES = readdirSync(SAMPLE_DIR)
  .filter((f) => /\.(md|html|txt|pdf|docx)$/.test(f))
  .map((f) => path.join(SAMPLE_DIR, f));

export async function signIn(page: Page): Promise<void> {
  await page.goto("/admin/login");
  await page.getByLabel("Email").fill("admin@kitebird.example");
  await page.getByLabel("Password").fill("demo-admin-2026");
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page).toHaveURL(/\/admin$/);
}

/** Serious and critical axe violations only, with a readable failure message. */
export async function expectNoSeriousA11yIssues(page: Page, label: string): Promise<void> {
  const results = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"]).analyze();
  const serious = results.violations.filter((v) => v.impact === "serious" || v.impact === "critical");
  const summary = serious.map((v) => `${v.id}: ${v.help} -> ${v.nodes.map((n) => n.target.join(" ")).slice(0, 3).join(" | ")}`);
  expect(summary, `${label} has serious accessibility issues`).toEqual([]);
}

export function widget(page: Page) {
  return {
    launcher: page.getByRole("button", { name: /Open chat|Close chat: Kitebird Help/ }).first(),
    input: page.getByRole("textbox", { name: /Ask Kitebird Help a question/ }),
    log: page.getByRole("log", { name: "Conversation" }),
    lastAnswer: page.locator(".msg.bot").last(),
  };
}

export async function ask(page: Page, question: string): Promise<void> {
  const w = widget(page);
  const bot = page.locator(".msg.bot");
  const before = await bot.count();
  await w.input.fill(question);
  await w.input.press("Enter");
  await expect(bot).toHaveCount(before + 1);
  // The answer is final once the feedback row or the handoff button is rendered.
  await expect(bot.nth(before).locator(".meta-row")).toBeVisible();
}
