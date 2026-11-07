import { expect, test } from "@playwright/test";
import { ask, CUSTOMER_SITE, SAMPLE_FILES, signIn, widget } from "./helpers";

test("ingest docs, ask on another origin, get a cited answer, hand off, see the ticket", async ({ page, context }) => {
  test.setTimeout(180_000);

  await test.step("admin uploads the sample help centre", async () => {
    await signIn(page);
    await page.getByRole("link", { name: "Documents" }).click();
    await expect(page.getByText("No documents yet")).toBeVisible();
    await page.locator("#file-upload").setInputFiles(SAMPLE_FILES);
    await expect(page.getByText(`${SAMPLE_FILES.length} files added.`)).toBeVisible();
    const rows = page.getByTestId("document-row");
    await expect(rows).toHaveCount(SAMPLE_FILES.length);
    await expect(rows.filter({ hasText: "Ready" })).toHaveCount(SAMPLE_FILES.length, { timeout: 90_000 });
    await expect(rows.filter({ hasText: "Possible prompt injection" })).toHaveCount(1);
    await expect(page.getByText(/chunks/).first()).toBeVisible();
  });

  await test.step("a visitor on the customer site (another origin) asks in the widget", async () => {
    await page.goto(CUSTOMER_SITE);
    const w = widget(page);
    await w.launcher.click();
    await expect(page.getByRole("dialog", { name: "Kitebird Help" })).toBeVisible();
    await expect(w.input).toBeFocused();
    await expect(page.getByText("Demo mode:")).toBeVisible();
    await ask(page, "How long does it take to fully charge a Glide from flat?");
  });

  await test.step("the answer cites its source and the citation opens the passage", async () => {
    const answer = widget(page).lastAnswer;
    await expect(answer).toContainText("4.5 hours");
    const cite = answer.locator("a.cite").first();
    await expect(cite).toBeVisible();
    await expect(cite).toHaveAttribute("href", /^http:\/\/localhost:3201\/sources\//);
    await expect(answer.getByRole("list", { name: "Sources" })).toContainText(/charg/i);

    const [source] = await Promise.all([context.waitForEvent("page"), cite.click()]);
    await source.waitForLoadState();
    await expect(source.getByRole("heading", { level: 1 })).toBeVisible();
    await expect(source.getByText(/4\.5 hours/).first()).toBeVisible();
    await source.close();

    await answer.getByRole("button", { name: "Yes, this helped" }).click();
    await expect(answer.getByRole("button", { name: "Yes, this helped" })).toHaveAttribute("aria-pressed", "true");
  });

  await test.step("a question the docs do not cover leads to a handoff", async () => {
    await ask(page, "Do you sell electric skateboards?");
    const answer = widget(page).lastAnswer;
    await expect(answer).toContainText(/couldn't find/i);
    await expect(answer.locator("a.cite")).toHaveCount(0);
    await answer.getByRole("button", { name: "Talk to a person" }).click();

    await expect(page.getByLabel("Your question (required)")).toHaveValue("Do you sell electric skateboards?");
    await page.getByRole("button", { name: "Send to support" }).click();
    await expect(page.getByText("Enter an email address like name@example.com.")).toBeVisible();
    await page.getByLabel("Your email (required)").fill("visitor@example.com");
    await page.getByLabel("Name (optional)").fill("Alex");
    await page.getByRole("button", { name: "Send to support" }).click();
    await expect(page.getByRole("heading", { name: "Request sent" })).toBeVisible();
    await expect(page.locator(".ticket-ref")).toHaveText(/^KB-\d{4}$/);
  });

  const ref = (await page.locator(".ticket-ref").textContent())?.trim() ?? "";

  await test.step("the ticket is in the admin inbox with the conversation", async () => {
    await page.goto("http://localhost:3201/admin/inbox");
    const detail = page.getByTestId("ticket-detail");
    await expect(detail).toContainText(ref);
    await expect(detail).toContainText("visitor@example.com");
    await expect(detail.getByRole("heading", { level: 2 })).toHaveText("Do you sell electric skateboards?");
    await expect(detail).toContainText("How long does it take to fully charge a Glide from flat?");

    await page.getByRole("link", { name: "Notification outbox" }).click();
    await expect(page.getByText(`[${ref}] Do you sell electric skateboards?`)).toHaveCount(3);

    await page.getByRole("link", { name: "Analytics" }).click();
    await expect(page.getByRole("heading", { level: 1, name: "Analytics" })).toBeVisible();
    await expect(page.getByRole("region", { name: "Unanswered questions" })).toContainText("Do you sell electric skateboards?");
  });
});
