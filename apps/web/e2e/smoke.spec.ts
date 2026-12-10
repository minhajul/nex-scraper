import { expect, test } from "@playwright/test";

// A throwaway account; `make e2e` removes accounts like this one after the run.
// Unique per test file: specs load in the same millisecond.
const email = `e2e-${Date.now()}-${Math.random().toString(36).slice(2, 8)}@example.test`;
const password = "correct-horse-battery";
const exampleText = "This domain is for use in documentation examples";

test("sign up, scrape a page, find it, delete it and sign out", async ({ page }) => {
  await page.goto("/register");
  await page.getByLabel("Email address").fill(email);
  await page.getByLabel("Password").fill(password);
  await page.getByRole("button", { name: "Create account" }).click();
  await expect(page).toHaveURL(/\/dashboard$/);

  // Submitting opens the scrape's page, which polls until the job completes and then shows its Markdown.
  await page.getByPlaceholder("https://example.com/docs").fill("https://example.com/");
  await page.getByRole("button", { name: "Scrape page" }).click();
  await expect(page).toHaveURL(/\/scrapes\/[0-9a-f-]{36}$/);
  const scrapeUrl = page.url();
  await expect(page.getByText(exampleText)).toBeVisible({ timeout: 60_000 });

  // It is listed in the history and among the dashboard's recent scrapes.
  await page.goto("/scrapes");
  await expect(page.getByRole("link", { name: /Example Domain/ })).toBeVisible();
  await page.goto("/dashboard");
  await expect(page.getByRole("link", { name: /Example Domain/ })).toBeVisible();

  // The Ask page opens on chat or on keyword search, depending on whether Claude is set up.
  await page.goto("/ask");
  await expect(
    page.getByRole("heading", { name: /Ask anything about your scrapes|Search your scraped pages/ }),
  ).toBeVisible();

  // Deleting asks for confirmation, then returns to an empty history.
  await page.goto(scrapeUrl);
  page.once("dialog", (dialog) => void dialog.accept());
  await page.getByRole("button", { name: "Delete" }).click();
  await expect(page).toHaveURL(/\/scrapes$/);
  await expect(page.getByText("Your collection starts here")).toBeVisible();

  await page.getByRole("button", { name: "Sign out" }).click();
  await expect(page).toHaveURL(/\/login$/);
  await page.goto("/dashboard");
  await expect(page).toHaveURL(/\/login$/);
});
