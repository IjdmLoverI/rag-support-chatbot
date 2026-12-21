import path from "node:path";
import { devices, expect, test, type Page } from "@playwright/test";
import sharp from "sharp";
import { ask, CUSTOMER_SITE, signIn, widget } from "./helpers";

const OUT = path.resolve(import.meta.dirname, "..", "docs", "screenshots");
const shot = (page: Page, name: string, fullPage = false) => page.screenshot({ path: path.join(OUT, name), fullPage, animations: "disabled" });

test.describe.configure({ mode: "serial" });

/** The README animation: a cited answer, then a question for a person, as a short looping GIF. */
test("demo.gif", async ({ browser }) => {
  const context = await browser.newContext({ viewport: { width: 1000, height: 660 }, colorScheme: "light", reducedMotion: "reduce" });
  const page = await context.newPage();
  const frames: Buffer[] = [];
  const delay: number[] = [];
  const frame = async (ms: number) => {
    frames.push(await page.screenshot({ animations: "disabled", caret: "hide" }));
    delay.push(ms);
  };
  const typeSlowly = async (text: string) => {
    for (let end = 8; end < text.length + 8; end += 8) {
      await widget(page).input.fill(text.slice(0, end));
      await frame(110);
    }
  };

  await page.goto(CUSTOMER_SITE);
  await expect(widget(page).launcher).toBeVisible();
  await frame(1200);
  await widget(page).launcher.click();
  await page.waitForTimeout(300);
  await frame(900);
  await typeSlowly("How long does a full charge take for the Glide?");
  await ask(page, "How long does a full charge take for the Glide?");
  await frame(3200);
  await typeSlowly("Do you sell electric skateboards?");
  await ask(page, "Do you sell electric skateboards?");
  await frame(2600);
  await widget(page).lastAnswer.getByRole("button", { name: "Talk to a person" }).click();
  await frame(900);
  await page.getByLabel("Your email (required)").fill("alex@example.com");
  await frame(1100);
  await page.getByRole("button", { name: "Send to support" }).click();
  await expect(page.getByRole("heading", { name: "Request sent" })).toBeVisible();
  await frame(3000);
  await sharp(frames, { join: { animated: true } }).gif({ delay, loop: 0, colours: 128 }).toFile(path.join(OUT, "demo.gif"));
  await context.close();
});

test("widget on the customer site, desktop", async ({ page }) => {
  await page.goto(CUSTOMER_SITE);
  await widget(page).launcher.click();
  await ask(page, "How long does a full charge take for the Glide?");
  await page.mouse.move(0, 0);
  await shot(page, "widget-desktop.png");
});

test("widget on the customer site, mobile", async ({ browser }) => {
  const context = await browser.newContext({ ...devices["Pixel 7"], colorScheme: "light" });
  const page = await context.newPage();
  await page.goto(CUSTOMER_SITE);
  await shot(page, "customer-site-mobile.png");
  await widget(page).launcher.click();
  await ask(page, "Can I take the battery on a plane?");
  await shot(page, "widget-mobile.png");
  await context.close();
});

test("conversation with citations on the hosted chat page", async ({ page }) => {
  await page.goto("/chat");
  await expect(widget(page).input).toBeVisible();
  await ask(page, "My display shows E04. What should I check?");
  await ask(page, "How many years is the frame covered?");
  await page.mouse.move(0, 0);
  await shot(page, "chat-citations.png");
});

test("admin pages", async ({ page }) => {
  await signIn(page);
  await page.goto("/admin");
  await expect(page.getByRole("heading", { name: "Analytics" })).toBeVisible();
  await shot(page, "admin-analytics.png", true);

  await page.goto("/admin/documents");
  await expect(page.getByTestId("document-row").first()).toBeVisible();
  await shot(page, "admin-documents.png");

  await page.goto("/admin/inbox");
  await expect(page.getByTestId("ticket-detail")).toBeVisible();
  await shot(page, "admin-inbox.png");

  await page.goto("/admin/outbox");
  await shot(page, "admin-outbox.png");

  await page.goto("/admin/conversations");
  await page.getByRole("table").getByRole("link", { name: /E04|frame/i }).first().click();
  await expect(page.getByRole("heading", { name: "Conversation" })).toBeVisible();
  await shot(page, "admin-conversation.png");

  await page.goto("/admin/settings");
  await page.getByLabel("Test question").fill("Can I put a child seat on the Fold?");
  await page.getByRole("button", { name: "Search" }).click();
  await expect(page.getByText(/Answerable|Would hand off/)).toBeVisible();
  await shot(page, "admin-settings.png", true);
});

test("dark mode admin", async ({ browser }) => {
  const context = await browser.newContext({ baseURL: "http://localhost:3201", viewport: { width: 1440, height: 900 }, colorScheme: "dark" });
  const page = await context.newPage();
  await signIn(page);
  await page.goto("/admin");
  await expect(page.getByRole("heading", { name: "Analytics" })).toBeVisible();
  await shot(page, "admin-analytics-dark.png");
  await context.close();
});
